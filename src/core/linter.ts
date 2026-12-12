import path from "node:path";
import type { Issue, IssuesFile, NotesConfig, ParsedNote, RunInfo } from "../shared/types.js";
import { compareString } from "../shared/stable.js";
import { toPosixPath } from "./fsutil.js";
import { walk } from "./vault.js";
import { frontmatterRules } from "./rules/frontmatter.js";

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
    const fm = frontmatterRules(note, config);
    issues.push(...fm);
    if (!fm.some((i) => i.severity === "error")) {
      issues.push(...lintInlineTags(note, config));
      issues.push(...lintWikiLinkNormalization(note));
    }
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
      fix: {
        canAutoFix: true,
        risk: "low",
        action: "replace_span",
        preview: { before: link.raw, after: canonical },
      },
      data: { replacement: canonical } satisfies Record<string, unknown>,
    });
  }
  return issues;
}

function lintWikiLinkResolution(note: ParsedNote): Issue[] {
  const issues: Issue[] = [];
  for (const link of note.links) {
    if (link.type !== "wiki" && link.type !== "md") continue;
    const resolved = link.resolved;
    if (!resolved) continue;
    if (resolved.status === "broken") {
      issues.push({
        ruleId: "LNK-010",
        severity: "error",
        noteId: note.id,
        path: note.meta.path,
        message: `Broken ${link.type} link (${resolved.reason}): ${link.targetRaw.trim()}`,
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
        message: `Ambiguous ${link.type} link: ${link.targetRaw.trim()}`,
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

async function lintUnreferencedAssets(
  vaultAbsPath: string,
  notes: ParsedNote[],
  config: NotesConfig,
): Promise<Issue[]> {
  const assetsDir = config.assets.assets_dir.replaceAll("\\", "/").replaceAll(/\/+$/g, "");
  const referenced = new Set<string>();
  for (const note of notes) for (const att of note.attachments) referenced.add(att.path);

  const assets = await walk(
    vaultAbsPath,
    (rel) => rel.startsWith(assetsDir + "/") && !/\.md$/i.test(rel),
    (rel) => !(rel === assetsDir || rel.startsWith(assetsDir + "/") || assetsDir.startsWith(rel + "/")),
  );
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
