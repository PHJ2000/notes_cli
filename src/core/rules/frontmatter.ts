import { isMap, isScalar, isSeq } from "yaml";
import type { Issue, NotesConfig, ParsedNote, Span } from "../../shared/types.js";
import { buildUtf8ByteOffsets } from "../utf8.js";
import { normalizeTag } from "../tags.js";
import { yamlMap } from "../yaml.js";
import { eolToString } from "../fsutil.js";

function literal(tag: string) {
  return /^(?:null|true|false|~|[-+.]?\d)/i.test(tag) ? JSON.stringify(tag) : tag;
}
function unsafe(note: ParsedNote, why: string): Issue[] {
  return [
    {
      ruleId: "FM-001",
      severity: "error",
      path: note.meta.path,
      noteId: note.id,
      message: why,
      fix: { canAutoFix: false, risk: "high", action: "none" },
    },
  ];
}
export function frontmatterRules(note: ParsedNote, config: NotesConfig): Issue[] {
  const fm = note.frontmatter;
  if (fm.invalid) return unsafe(note, "YAML 머리말을 확인하세요. 이 노트는 수정하지 않습니다.");
  const issues: Issue[] = [];
  const eol = eolToString(note.meta.eol);
  const missing = new Set(
    note.inlineTags
      .map((t) => t.normalized)
      .filter(Boolean)
      .sort(),
  );
  const raw = fm.rawText ?? "";
  const offsets = buildUtf8ByteOffsets(raw);
  const start = fm.rawSpan?.start ?? 0;
  const bytes = (from: number, to = from): Span => ({
    start: start + offsets[from]!,
    end: start + offsets[to]!,
  });
  function patch(
    ruleId: string,
    message: string,
    span: Span,
    replacement: string,
    before?: string,
    tags?: string[],
  ) {
    issues.push({
      ruleId,
      severity: "warn",
      path: note.meta.path,
      noteId: note.id,
      message,
      span,
      fix: {
        canAutoFix: true,
        risk: "low",
        action: "edit_frontmatter",
        ...(before ? { preview: { before, after: replacement } } : {}),
      },
      data: { patches: [{ span, replacement }], ...(tags ? { missing: tags } : {}) },
    });
  }
  function add(span: Span, replacement: string) {
    if (missing.size)
      patch(
        "TAG-010",
        "Insert missing frontmatter tags: " + [...missing].join(", "),
        span,
        replacement,
        undefined,
        [...missing],
      );
  }
  const sequence = (indent: string) => [...missing].map((t) => indent + "- " + literal(t) + eol).join("");
  const block = () => "tags:" + eol + sequence("  ");
  if (!fm.exists) {
    add(bytes(0), "---" + eol + block() + "---" + eol + eol);
    return issues;
  }
  const doc = yamlMap(raw);
  const root = doc.contents;
  if (!root) {
    add(bytes(raw.length), block());
    return issues;
  }
  if (!isMap(root) || root.flow) return unsafe(note, "한 줄 YAML 객체는 수동으로 확인하세요.");
  for (const item of root.items) {
    if (!isScalar(item.key) || !item.key.range) continue;
    const key = item.key.value;
    if (key === "tag" || key === "alias") {
      const plural = key === "tag" ? "tags" : "aliases";
      if (root.has(plural)) return unsafe(note, "같은 뜻의 머리말 항목이 중복됩니다. " + key + " / " + plural);
      patch(
        "FM-010",
        "Rename frontmatter key " + key + ": -> " + plural + ":",
        bytes(item.key.range[0], item.key.range[1]),
        plural,
        key,
      );
    }
  }
  if (!root.has("tags") && !root.has("tag")) {
    add(bytes(raw.length), block());
    return issues;
  }
  const value = root.get(root.has("tags") ? "tags" : "tag", true);
  if (!isSeq(value) || !value.range) return unsafe(note, "태그가 목록 형식이 아닙니다. 수동으로 확인하세요.");
  for (const item of value.items) {
    if (!isScalar(item) || typeof item.value !== "string" || !item.range)
      return unsafe(note, "중첩되거나 문자열이 아닌 태그는 수동으로 확인하세요.");
    const token = item.value;
    const { normalized, usedAlias } = normalizeTag(token, config);
    if (
      !normalized ||
      !/^[#\p{L}\p{N}_ /-]+$/u.test(token) ||
      /[\r\n]/.test(raw.slice(item.range[0], item.range[1]))
    )
      return unsafe(note, "복합 태그는 자동 변경하지 않습니다.");
    missing.delete(normalized);
    if (normalized === token) continue;
    const span = bytes(item.range[0], item.range[1]);
    const before = raw.slice(item.range[0], item.range[1]);
    const after = before.startsWith("'")
      ? "'" + normalized + "'"
      : before.startsWith('"')
        ? JSON.stringify(normalized)
        : literal(normalized);
    patch(
      usedAlias ? "TAG-020" : "TAG-001",
      (usedAlias ? "Replace frontmatter tag alias " : "Normalize frontmatter tag ") +
        token +
        " -> " +
        normalized,
      span,
      after,
      before,
    );
  }
  if (!missing.size) return issues;
  const [a, b] = value.range;
  if (value.flow) {
    const form = raw.slice(a, b);
    if (form.includes("\n") || !form.endsWith("]"))
      return unsafe(note, "여러 줄에 걸친 대괄호 목록은 수동으로 확인하세요.");
    const inner = form.slice(1, -1).trimEnd();
    const separator = inner.endsWith(",") ? " " : inner ? ", " : "";
    add(bytes(a + 1 + inner.length), separator + [...missing].map(literal).join(", "));
  } else {
    const pos = raw.lastIndexOf("\n", a - 1) + 1;
    const indent = raw.slice(pos, a);
    if (!/^ *$/.test(indent) || raw[a] !== "-") return unsafe(note, "목록 들여쓰기를 수동으로 확인하세요.");
    add(bytes(pos), sequence(indent));
  }
  return issues;
}
