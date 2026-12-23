import { linkMenus, type LinkMenu } from "../core/linkChoices.js";
import type { Analysis } from "../core/analysis.js";
import { stripUtf8Bom, sha256Hex } from "../core/fsutil.js";
import { source } from "../core/transaction.js";
import type { Issue, Operation } from "../shared/types.js";
import { stableJsonStringify } from "../shared/stable.js";

export type Finding = {
  path: string;
  rule: string;
  level: string;
  label: string;
  info: string;
  line: number | null;
  candidates: string[];
  menu?: LinkMenu;
  repair: boolean;
  before: string;
  after: string;
};
export type Card = { path: string; title: string; tags: string[]; to: string[]; from: string[] };
export type Snapshot = {
  name: string;
  planId: string;
  notes: Card[];
  items: Finding[];
  edits: number;
  edges: number;
};
function label(issue: Issue): [string, string] {
  const data = issue.data as { reason?: string; asset?: string; missing?: string[] } | undefined;
  const message = issue.message;
  switch (issue.ruleId) {
    case "FM-001":
      return ["머리말 확인", message];
    case "FM-010":
      return ["속성 이름 통일", "단수형 속성명을 복수형으로 바꿉니다."];
    case "LNK-010":
      return [
        data?.reason === "missing_anchor" ? "제목 위치를 찾을 수 없음" : "연결할 노트를 찾을 수 없음",
        "경로와 제목을 확인하세요. 다른 노트를 자동 선택하지 않습니다.",
      ];
    case "LNK-040":
      return ["같은 이름의 노트", "목적지를 확인한 뒤 하위 폴더를 포함한 경로로 바꿔 주세요."];
    case "LNK-020":
      return ["위키 링크 공백", "대괄호 안에서 구분 기호 앞뒤의 공백을 정리합니다."];
    case "TAG-001":
      return ["태그 표기 통일", "영문 대소문자, 밑줄과 띄어쓰기를 정리합니다."];
    case "TAG-010":
      return ["속성에 태그 추가", "본문에서 찾아낸 태그를 YAML 목록에도 기록합니다."];
    case "TAG-020":
      return ["태그 별칭 통합", "보관함에 지정한 대표 태그로 바꿉니다."];
    case "AST-001":
      return data?.asset
        ? ["첨부 파일 없음", data.asset]
        : [
            "참조가 없는 첨부",
            "검사 범위의 노트에서 이 파일을 찾지 못했습니다. 사용 여부는 직접 확인해 주세요.",
          ];
    case "NAM-001":
      return [
        "파일명 공백",
        "Inbox의 일일 기록 외 파일에 공백이 있습니다. 이름과 연결 경로를 함께 살펴보세요.",
      ];
    default:
      return [issue.ruleId, message];
  }
}
function group<K, V>(map: Map<K, V[]>, key: K, item: V) {
  if (!map.has(key)) map.set(key, []);
  map.get(key)!.push(item);
}
function position(start: number, breaks: number[]) {
  let left = 0,
    right = breaks.length;
  while (left < right) {
    const m = (left + right) >>> 1;
    if (breaks[m]! < start) left = m + 1;
    else right = m;
  }
  return left + 1;
}
function sample(v: string) {
  return v.length < 480 ? v : v.slice(0, 477) + "…";
}
// The report contains selected fragments, not the entire vault or the root path.
export async function snapshot(root: string, name: string, a: Analysis): Promise<Snapshot> {
  const notes: Card[] = a.graph.nodes.map((n) => ({
    title: sample(n.title),
    path: n.path,
    tags: [],
    from: [],
    to: [],
  }));
  const byPath = new Map(notes.map((n) => [n.path, n]));
  const links = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const { from, to } of a.graph.edges) {
    if (!links.has(from)) links.set(from, new Set());
    if (!reverse.has(to)) reverse.set(to, new Set());
    links.get(from)!.add(to);
    reverse.get(to)!.add(from);
  }
  for (const card of notes) {
    card.from = [...(reverse.get(card.path) ?? [])];
    card.to = [...(links.get(card.path) ?? [])];
  }
  for (const tag of a.tags.tags) for (const p of tag.notes) byPath.get(p)?.tags.push(sample(tag.tag));
  for (const n of a.index.notes) {
    const card = byPath.get(n.id)!;
    card.tags = [
      ...new Set([...card.tags, ...n.inlineTags.map((t) => sample(t.normalized)).filter(Boolean)]),
    ].sort();
  }
  const byStart = new Map<string, Map<number, LinkMenu>>();
  for (const { note, link, id, sequence, options } of linkMenus(root, a.index.notes).values()) {
    if (!byStart.has(note.id)) byStart.set(note.id, new Map());
    byStart.get(note.id)!.set(link.span.start, { id, sequence, options });
  }
  const meta = new Map(a.index.notes.map((n) => [n.id, n.meta.contentHash]));
  const items: Finding[] = [];
  const issues = new Map<string, Issue[]>();
  const ops = new Map<string, Operation>(a.plan.operations.map((op) => [op.reason.issueRef, op]));
  for (const issue of a.issues.issues) group(issues, issue.path, issue);
  for (const [file, rows] of issues) {
    let content = Buffer.alloc(0) as Buffer;
    const breaks: number[] = [];
    if (meta.has(file)) {
      content = stripUtf8Bom((await source(root, file)).bytes).content;
      if (sha256Hex(content) !== meta.get(file))
        throw Error("검사 중에 내용이 달라졌습니다. 다시 실행해 주세요.");
      for (let i = content.indexOf(10); i !== -1; i = content.indexOf(10, i + 1)) breaks.push(i);
    }
    for (const issue of rows) {
      const [title, info] = label(issue);
      const { span } = issue;
      const op = ops.get(sha256Hex(Buffer.from(stableJsonStringify(issue, 0))));
      const candidates =
        (issue.data as { candidates?: { path: string }[] } | undefined)?.candidates?.map((c) => c.path) ?? [];
      items.push({
        path: file,
        label: title,
        rule: issue.ruleId,
        level: issue.severity,
        info: sample(info),
        line: span ? position(span.start, breaks) : null,
        candidates,
        menu: issue.ruleId === "LNK-040" && span ? byStart.get(file)?.get(span.start) : undefined,
        repair: !!op,
        before: span ? sample(content.subarray(span.start, span.end).toString()) : "",
        after: op ? sample(op.patches.map((p) => p.replacement).join("\n")) : "",
      });
    }
  }
  items.sort(
    (a, b) =>
      Number(b.level === "error") - Number(a.level === "error") || Number(a.repair) - Number(b.repair),
  );
  return {
    name,
    planId: a.plan.planId,
    notes,
    items,
    edits: a.plan.summary.filesToEdit,
    edges: a.graph.edges.length,
  };
}
