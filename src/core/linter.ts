import crypto from "node:crypto";
import path from "node:path";

import fg from "fast-glob";

import type { Issue, IssuesFile, NotesConfig, ParsedNote, Patch, RunInfo, Span } from "../shared/types.js";
import { compareString, stableJsonStringify } from "../shared/stable.js";
import { eolToString, toPosixPath } from "./fsutil.js";
import { slugifyObsidianHeading } from "./resolver.js";
import { extractFrontmatterTagStrings, normalizeTag } from "./tags.js";
import { buildUtf8ByteOffsets, byteSpanFromStringSpan } from "./utf8.js";

type FixPatchData = { patches: Patch[] };

function issueRef(issue: Issue): string {
  const key = stableJsonStringify(issue, 0);
  return crypto.createHash("sha256").update(key).digest("hex");
}

function cmpSeverity(a: Issue["severity"], b: Issue["severity"]): number {
  const rank = (s: Issue["severity"]) => (s === "error" ? 0 : s === "warn" ? 1 : 2);
  return rank(a) - rank(b);
}

export async function lintVault(
  vaultAbsPath: string,
  rootForOutput: string,
  notes: ParsedNote[],
  config: NotesConfig,
): Promise<IssuesFile> {
  const run: RunInfo = { version: "0.1", profile: "obsidian", root: rootForOutput, command: "lint" };
  const issues: Issue[] = [];

  for (const note of notes) {
    issues.push(...lintInlineTags(note, config));
    issues.push(...lintFrontmatterKeyRenames(note));
    issues.push(...lintFrontmatterTags(note, config));
    issues.push(...lintTagCanonicalFrontmatter(note, config));
    issues.push(...lintWikiLinkNormalization(note));
    issues.push(...lintWikiLinkResolution(note));
    issues.push(...lintAssets(note));
    issues.push(...lintNaming(note));
  }

  issues.push(...(await lintUnreferencedAssets(vaultAbsPath, notes, config)));

  issues.sort((a, b) => {
    const spanA = a.span?.start ?? -1;
    const spanB = b.span?.start ?? -1;
    return (
      compareString(a.path, b.path) ||
      compareString(a.ruleId, b.ruleId) ||
      cmpSeverity(a.severity, b.severity) ||
      spanA - spanB ||
      compareString(a.message, b.message)
    );
  });

  const summary = {
    bySeverity: {
      error: issues.filter((i) => i.severity === "error").length,
      warn: issues.filter((i) => i.severity === "warn").length,
      info: issues.filter((i) => i.severity === "info").length,
    },
    total: issues.length,
  } as const;

  return { run, summary, issues };
}

function lintInlineTags(note: ParsedNote, config: NotesConfig): Issue[] {
  const issues: Issue[] = [];
  for (const t of note.inlineTags) {
    if (t.normalized.length === 0) continue;
    if (t.usedAlias && t.raw !== t.normalized) {
      issues.push({
        ruleId: "TAG-020",
        severity: "warn",
        noteId: note.id,
        path: note.meta.path,
        message: `Replace tag alias #${t.raw} -> #${t.normalized}`,
        span: t.span,
        fix: {
          canAutoFix: true,
          risk: "low",
          action: "replace_span",
          preview: { before: `#${t.raw}`, after: `#${t.normalized}` },
        },
        data: { replacement: `#${t.normalized}` } satisfies Record<string, unknown>,
      });
    } else if (!t.usedAlias && t.raw !== t.normalized) {
      issues.push({
        ruleId: "TAG-001",
        severity: "warn",
        noteId: note.id,
        path: note.meta.path,
        message: `Normalize tag #${t.raw} -> #${t.normalized}`,
        span: t.span,
        fix: {
          canAutoFix: true,
          risk: "low",
          action: "replace_span",
          preview: { before: `#${t.raw}`, after: `#${t.normalized}` },
        },
        data: { replacement: `#${t.normalized}` } satisfies Record<string, unknown>,
      });
    }
  }
  return issues;
}

function lintFrontmatterKeyRenames(note: ParsedNote): Issue[] {
  if (!note.frontmatter.exists || !note.frontmatter.rawText || !note.frontmatter.rawSpan) return [];

  const rawText = note.frontmatter.rawText;
  const baseByte = note.frontmatter.rawSpan.start;
  const byteOffsets = buildUtf8ByteOffsets(rawText);
  const issues: Issue[] = [];

  const re = /^(\s*)(tag|alias)(\s*):/gmu;
  for (const m of rawText.matchAll(re)) {
    const key = m[2]!;
    const replacement = key === "tag" ? "tags" : "aliases";
    if (key === replacement) continue;
    const start = (m.index ?? 0) + (m[1]?.length ?? 0);
    const end = start + key.length;
    const span = addBaseSpan(baseByte, byteSpanFromStringSpan(byteOffsets, { start, end }));
    issues.push({
      ruleId: "FM-010",
      severity: "warn",
      noteId: note.id,
      path: note.meta.path,
      message: `Rename frontmatter key ${key}: -> ${replacement}:`,
      span,
      fix: {
        canAutoFix: true,
        risk: "low",
        action: "edit_frontmatter",
        preview: { before: key, after: replacement },
      },
      data: { patches: [{ span, replacement }] } satisfies FixPatchData,
    });
  }

  return issues;
}

function lintFrontmatterTags(note: ParsedNote, config: NotesConfig): Issue[] {
  if (!note.frontmatter.exists || !note.frontmatter.rawText || !note.frontmatter.rawSpan) return [];

  const occ = findFrontmatterTagOccurrences(note, config);
  const issues: Issue[] = [];
  for (const t of occ) {
    if (!t.normalized) continue;
    if (t.usedAlias && t.raw !== t.normalized) {
      issues.push({
        ruleId: "TAG-020",
        severity: "warn",
        noteId: note.id,
        path: note.meta.path,
        message: `Replace frontmatter tag alias ${t.raw} -> ${t.normalized}`,
        span: t.span,
        fix: { canAutoFix: true, risk: "low", action: "edit_frontmatter", preview: { before: t.raw, after: t.normalized } },
        data: { patches: [{ span: t.span, replacement: t.normalized }] } satisfies FixPatchData,
      });
    } else if (!t.usedAlias && t.raw !== t.normalized) {
      issues.push({
        ruleId: "TAG-001",
        severity: "warn",
        noteId: note.id,
        path: note.meta.path,
        message: `Normalize frontmatter tag ${t.raw} -> ${t.normalized}`,
        span: t.span,
        fix: { canAutoFix: true, risk: "low", action: "edit_frontmatter", preview: { before: t.raw, after: t.normalized } },
        data: { patches: [{ span: t.span, replacement: t.normalized }] } satisfies FixPatchData,
      });
    }
  }
  return issues;
}

function lintTagCanonicalFrontmatter(note: ParsedNote, config: NotesConfig): Issue[] {
  const inlineNormalized = [...new Set(note.inlineTags.map((t) => t.normalized).filter(Boolean))].sort(compareString);
  if (inlineNormalized.length === 0) return [];

  const fmRaw = extractFrontmatterTagStrings(note.frontmatter.data);
  const fmNormalized = fmRaw.map((t) => normalizeTag(t, config).normalized).filter(Boolean);
  const fmSet = new Set(fmNormalized);

  const missing = inlineNormalized.filter((t) => !fmSet.has(t));
  if (missing.length === 0) return [];

  const patches = buildFrontmatterTagInsertionPatches(note, missing);
  if (patches.length === 0) return [];

  const span = patches[0]!.span;
  const issue: Issue = {
    ruleId: "TAG-010",
    severity: "warn",
    noteId: note.id,
    path: note.meta.path,
    message: `Insert missing frontmatter tags: ${missing.join(", ")}`,
    span,
    fix: { canAutoFix: true, risk: "low", action: "edit_frontmatter" },
    data: { missing, patches } satisfies FixPatchData & { missing: string[] },
  };
  return [issue];
}

function lintWikiLinkNormalization(note: ParsedNote): Issue[] {
  const issues: Issue[] = [];
  for (const link of note.links) {
    if (link.type !== "wiki") continue;
    const canonical = canonicalizeWikiLink(link);
    if (canonical === link.raw) continue;
    issues.push({
      ruleId: "LNK-020",
      severity: "warn",
      noteId: note.id,
      path: note.meta.path,
      message: "Normalize wiki link spacing",
      span: link.span,
      fix: { canAutoFix: true, risk: "low", action: "replace_span", preview: { before: link.raw, after: canonical } },
      data: { replacement: canonical } satisfies Record<string, unknown>,
    });
  }
  return issues;
}

function lintWikiLinkResolution(note: ParsedNote): Issue[] {
  const issues: Issue[] = [];
  for (const link of note.links) {
    if (link.type !== "wiki") continue;
    const resolved = link.resolved;
    if (!resolved) continue;
    if (resolved.status === "broken") {
      issues.push({
        ruleId: "LNK-010",
        severity: "error",
        noteId: note.id,
        path: note.meta.path,
        message: `Broken wiki link (${resolved.reason}): ${link.targetRaw.trim()}`,
        span: link.span,
        data: { reason: resolved.reason, candidates: resolved.candidates },
        fix: { canAutoFix: false, risk: "high", action: "none" },
      });
    } else if (resolved.status === "ambiguous") {
      issues.push({
        ruleId: "LNK-040",
        severity: "error",
        noteId: note.id,
        path: note.meta.path,
        message: `Ambiguous wiki link: ${link.targetRaw.trim()}`,
        span: link.span,
        data: { candidates: resolved.candidates },
        fix: { canAutoFix: false, risk: "high", action: "none" },
      });
    }
  }
  return issues;
}

function lintAssets(note: ParsedNote): Issue[] {
  const issues: Issue[] = [];
  for (const att of note.attachments) {
    if (att.exists) continue;
    issues.push({
      ruleId: "AST-001",
      severity: "error",
      noteId: note.id,
      path: note.meta.path,
      message: `Missing asset: ${att.path}`,
      span: att.span,
      data: { asset: att.path, kind: att.kind },
      fix: { canAutoFix: false, risk: "high", action: "none" },
    });
  }
  return issues;
}

async function lintUnreferencedAssets(vaultAbsPath: string, notes: ParsedNote[], config: NotesConfig): Promise<Issue[]> {
  const assetsDir = config.assets.assets_dir.replaceAll("\\", "/").replaceAll(/\/+$/g, "");
  const referenced = new Set<string>();
  for (const note of notes) for (const att of note.attachments) referenced.add(att.path);

  const assets = await fg([`${assetsDir}/**/*`], { cwd: vaultAbsPath, onlyFiles: true, dot: true });
  const issues: Issue[] = [];
  for (const rel of assets.map((p) => toPosixPath(p)).sort(compareString)) {
    if (referenced.has(rel)) continue;
    issues.push({
      ruleId: "AST-001",
      severity: "warn",
      noteId: `asset:${rel}`,
      path: rel,
      message: `Unreferenced asset: ${rel}`,
      fix: { canAutoFix: false, risk: "low", action: "none" },
    });
  }
  return issues;
}

function lintNaming(note: ParsedNote): Issue[] {
  const p = note.meta.path;
  if (!p.startsWith("Inbox/")) return [];
  const base = path.posix.basename(p);
  const isAllowedDaily = /^Daily \d{4}-\d{2}-\d{2}\.md$/i.test(base);
  if (isAllowedDaily) return [];
  if (!base.includes(" ")) return [];
  return [
    {
      ruleId: "NAM-001",
      severity: "warn",
      noteId: note.id,
      path: note.meta.path,
      message: "Inbox filename contains spaces",
      fix: { canAutoFix: false, risk: "low", action: "none" },
    },
  ];
}

function canonicalizeWikiLink(link: ParsedNote["links"][number]): string {
  const target = link.targetRaw.trim();
  const anchor = link.anchorRaw?.trim() ?? "";
  const alias = link.aliasText?.trim() ?? "";
  const inner = `${target}${anchor ? `#${anchor}` : ""}${alias ? `|${alias}` : ""}`;
  return `${link.embed ? "!" : ""}[[${inner}]]`;
}

function addBaseSpan(baseByte: number, span: Span): Span {
  return { start: baseByte + span.start, end: baseByte + span.end };
}

type TagOccurLite = { raw: string; normalized: string; usedAlias: boolean; span: Span };

function findFrontmatterTagOccurrences(note: ParsedNote, config: NotesConfig): TagOccurLite[] {
  if (!note.frontmatter.rawText || !note.frontmatter.rawSpan) return [];
  const rawText = note.frontmatter.rawText;
  const baseByte = note.frontmatter.rawSpan.start;
  const byteOffsets = buildUtf8ByteOffsets(rawText);

  const lines = rawText.split(/\r?\n/);
  let offsetIndex = 0;
  for (let i = 0; i < lines.length; i++) offsetIndex += lines[i]!.length + 1;
  void offsetIndex;

  const occur: TagOccurLite[] = [];

  let lineStart = 0;
  while (lineStart < rawText.length) {
    const lineEnd = rawText.indexOf("\n", lineStart);
    const nextLineStart = lineEnd === -1 ? rawText.length : lineEnd + 1;
    const line = rawText.slice(lineStart, nextLineStart).replace(/\r?\n$/, "");

    const m = /^(\s*)(tags|tag)(\s*):(\s*)(.*)$/.exec(line);
    if (m) {
      const valueStartInLine = (m[1]?.length ?? 0) + (m[2]?.length ?? 0) + (m[3]?.length ?? 0) + 1 + (m[4]?.length ?? 0);
      const value = m[5] ?? "";
      if (value.trimStart().startsWith("[") && value.includes("]")) {
        const open = line.indexOf("[", valueStartInLine);
        const close = line.indexOf("]", open + 1);
        if (open !== -1 && close !== -1) {
          occur.push(...parseInlineListTagOccur(rawText, byteOffsets, baseByte, lineStart, open, close, config));
        }
      } else {
        occur.push(...parseMultilineListTagOccur(rawText, byteOffsets, baseByte, lineStart, nextLineStart, m[1]?.length ?? 0, config));
      }
    }

    lineStart = nextLineStart;
  }

  return occur;
}

function parseInlineListTagOccur(
  rawText: string,
  byteOffsets: Uint32Array,
  baseByte: number,
  lineStart: number,
  bracketOpen: number,
  bracketClose: number,
  config: NotesConfig,
): TagOccurLite[] {
  const occur: TagOccurLite[] = [];
  let p = bracketOpen + 1;
  while (p < bracketClose) {
    while (p < bracketClose && /\s/.test(rawText[lineStart + p] ?? "")) p++;
    const tokenStart = p;
    while (p < bracketClose && rawText[lineStart + p] !== ",") p++;
    const tokenEndRaw = p;
    const token = rawText
      .slice(lineStart + tokenStart, lineStart + tokenEndRaw)
      .trim();
    if (token.length > 0) {
      const trimmedStart = lineStart + tokenStart + leadingSpaceCount(rawText.slice(lineStart + tokenStart, lineStart + tokenEndRaw));
      const trimmedEnd = trimmedStart + token.length;
      const { normalized, usedAlias } = normalizeTag(token, config);
      occur.push({
        raw: token,
        normalized,
        usedAlias,
        span: addBaseSpan(baseByte, byteSpanFromStringSpan(byteOffsets, { start: trimmedStart, end: trimmedEnd })),
      });
    }
    while (p < bracketClose && rawText[lineStart + p] !== "\n" && rawText[lineStart + p] !== ",") p++;
    if (rawText[lineStart + p] === ",") p++;
  }
  return occur;
}

function leadingSpaceCount(value: string): number {
  let i = 0;
  while (i < value.length && /\s/.test(value[i]!)) i++;
  return i;
}

function parseMultilineListTagOccur(
  rawText: string,
  byteOffsets: Uint32Array,
  baseByte: number,
  tagsLineStart: number,
  nextLineStart: number,
  tagsIndentLen: number,
  config: NotesConfig,
): TagOccurLite[] {
  const occur: TagOccurLite[] = [];
  let lineStart = nextLineStart;
  while (lineStart < rawText.length) {
    const lineEnd = rawText.indexOf("\n", lineStart);
    const next = lineEnd === -1 ? rawText.length : lineEnd + 1;
    const line = rawText.slice(lineStart, next).replace(/\r?\n$/, "");
    const indentLen = line.match(/^\s*/)?.[0].length ?? 0;
    if (line.trim().length === 0) {
      lineStart = next;
      continue;
    }
    if (indentLen <= tagsIndentLen && /^\s*\w+\s*:/.test(line)) break;
    const m = /^(\s*)-\s+(.*)$/.exec(line);
    if (m) {
      const itemIndentLen = (m[1]?.length ?? 0) + 1; // after '-'
      let tokenStart = lineStart + itemIndentLen;
      while (tokenStart < lineStart + line.length && /\s/.test(rawText[tokenStart] ?? "")) tokenStart++;
      let tokenEnd = lineStart + line.length;
      const hashIdx = line.indexOf("#");
      if (hashIdx !== -1) tokenEnd = Math.min(tokenEnd, lineStart + hashIdx);
      const token = rawText.slice(tokenStart, tokenEnd).trimEnd();
      if (token.length > 0) {
        const trimmedEnd = tokenStart + token.length;
        const { normalized, usedAlias } = normalizeTag(token, config);
        occur.push({
          raw: token,
          normalized,
          usedAlias,
          span: addBaseSpan(baseByte, byteSpanFromStringSpan(byteOffsets, { start: tokenStart, end: trimmedEnd })),
        });
      }
      lineStart = next;
      continue;
    }
    lineStart = next;
  }
  return occur;
}

function buildFrontmatterTagInsertionPatches(note: ParsedNote, missingNormalized: string[]): Patch[] {
  const eol = eolToString(note.meta.eol);
  const missing = [...missingNormalized].filter(Boolean).sort(compareString);
  if (missing.length === 0) return [];

  if (!note.frontmatter.exists) {
    const block =
      `---${eol}` +
      `tags:${eol}` +
      missing.map((t) => `  - ${t}${eol}`).join("") +
      `---${eol}${eol}`;
    return [{ span: { start: 0, end: 0 }, replacement: block }];
  }

  if (!note.frontmatter.rawText || !note.frontmatter.rawSpan) return [];

  const rawText = note.frontmatter.rawText;
  const baseByte = note.frontmatter.rawSpan.start;
  const byteOffsets = buildUtf8ByteOffsets(rawText);

  const m = /^(\s*)(tags|tag)(\s*):(\s*)(.*)$/gmu.exec(rawText);
  if (m) {
    const matchIndex = m.index ?? 0;
    const lineStart = matchIndex;
    const lineEnd = rawText.indexOf("\n", lineStart);
    const nextLineStart = lineEnd === -1 ? rawText.length : lineEnd + 1;
    const line = rawText.slice(lineStart, nextLineStart).replace(/\r?\n$/, "");
    const valueStartInLine = (m[1]?.length ?? 0) + (m[2]?.length ?? 0) + (m[3]?.length ?? 0) + 1 + (m[4]?.length ?? 0);
    const value = m[5] ?? "";
    if (value.trimStart().startsWith("[") && value.includes("]")) {
      const open = line.indexOf("[", valueStartInLine);
      const close = line.indexOf("]", open + 1);
      if (open !== -1 && close !== -1) {
        const innerStart = lineStart + open + 1;
        const innerEnd = lineStart + close;
        const existing = line
          .slice(open + 1, close)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const existingSet = new Set(existing.map((s) => s));
        const toAdd = missing.filter((t) => !existingSet.has(t));
        if (toAdd.length === 0) return [];

        const trimmedInner = line.slice(open + 1, close).replace(/\s+$/g, "");
        const hasAny = trimmedInner.trim().length > 0;
        const insert = (hasAny ? ", " : "") + toAdd.join(", ");
        const insertPos = lineStart + open + 1 + trimmedInner.length;
        const span = addBaseSpan(baseByte, byteSpanFromStringSpan(byteOffsets, { start: insertPos, end: insertPos }));
        return [{ span, replacement: insert }];
      }
    }

    // multiline list insertion
    const indentLen = (m[1]?.length ?? 0);
    const itemIndent = " ".repeat(indentLen + 2);
    const insertion = missing.map((t) => `${itemIndent}- ${t}${eol}`).join("");
    const span = addBaseSpan(baseByte, byteSpanFromStringSpan(byteOffsets, { start: nextLineStart, end: nextLineStart }));
    return [{ span, replacement: insertion }];
  }

  // tags key missing: insert at end of frontmatter YAML (rawSpan end)
  const insertAt = baseByte + (note.frontmatter.rawSpan.end - note.frontmatter.rawSpan.start);
  const span = { start: insertAt, end: insertAt };
  const insertion = `tags:${eol}${missing.map((t) => `  - ${t}${eol}`).join("")}`;
  return [{ span, replacement: insertion }];
}

