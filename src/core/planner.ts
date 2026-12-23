import { sha256Hex } from "./fsutil.js";

import type { Issue, IssuesFile, Operation, Patch, Plan, ParsedNote } from "../shared/types.js";
import { compareString, stableJsonStringify } from "../shared/stable.js";
import { validatePatches } from "./span.js";

function digest(value: unknown): string {
  return sha256Hex(Buffer.from(stableJsonStringify(value, 0)));
}

export function editOperation(
  note: ParsedNote,
  patches: Patch[],
  risk: Operation["risk"],
  reason: Operation["reason"],
): Operation {
  const base: Omit<Operation, "opId"> = {
    type: "edit_text",
    filePath: note.meta.path,
    precondition: { contentHash: note.meta.contentHash },
    patches: [...patches].sort((a, b) => b.span.start - a.span.start || b.span.end - a.span.end),
    risk,
    reason,
  };
  return { ...base, opId: digest(base) };
}

function isPatchArray(value: unknown): value is Patch[] {
  if (!Array.isArray(value)) return false;
  return value.every((p) => typeof p === "object" && p !== null && "span" in p && "replacement" in p);
}

export function buildPlan(rootForOutput: string, notes: ParsedNote[], issuesFile: IssuesFile): Plan {
  const noteByPath = new Map(notes.map((n) => [n.meta.path, n]));

  const candidateOps: Operation[] = [];
  for (const issue of issuesFile.issues) {
    if (!issue.fix?.canAutoFix) continue;
    const note = noteByPath.get(issue.path);
    if (!note) continue;

    const patches = patchesForIssue(issue);
    if (patches.length === 0) continue;

    candidateOps.push(
      editOperation(note, patches, issue.fix.risk, {
        ruleId: issue.ruleId,
        issueRef: digest(issue),
      }),
    );
  }

  candidateOps.sort((a, b) => compareString(a.filePath, b.filePath) || compareString(a.opId, b.opId));

  const operations: Operation[] = [];
  const byFile = new Map<string, Operation[]>();
  for (const op of candidateOps) {
    const list = byFile.get(op.filePath) ?? [];
    list.push(op);
    byFile.set(op.filePath, list);
  }

  for (const [filePath, ops] of [...byFile.entries()].sort(([a], [b]) => compareString(a, b))) {
    const allPatches = ops.flatMap((o) => o.patches);
    const note = noteByPath.get(filePath);
    if (!note) continue;
    try {
      validatePatches(allPatches, Number.MAX_SAFE_INTEGER);
    } catch {
      continue; // exclude conflicting file
    }
    operations.push(...ops);
  }

  return assemblePlan(rootForOutput, operations);
}

export function assemblePlan(rootForOutput: string, operations: Operation[]): Plan {
  const riskCounts: Record<string, number> = {};
  for (const op of operations) riskCounts[op.risk] = (riskCounts[op.risk] ?? 0) + 1;
  const filesToEdit = new Set(operations.map((o) => o.filePath)).size;
  const totalPatches = operations.reduce((sum, o) => sum + o.patches.length, 0);

  const planWithoutId: Omit<Plan, "planId"> = {
    profile: "obsidian",
    root: rootForOutput,
    operations,
    summary: { filesToEdit, totalPatches, riskCounts },
  };

  return { ...planWithoutId, planId: digest(planWithoutId) };
}

function patchesForIssue(issue: Issue): Patch[] {
  if (!issue.fix) return [];
  if (issue.fix.action === "replace_span") {
    if (!issue.span) return [];
    const data = issue.data as Record<string, unknown> | undefined;
    const replacement = typeof data?.replacement === "string" ? data.replacement : "";
    if (replacement.length === 0) return [];
    return [{ span: issue.span, replacement }];
  }
  if (issue.fix.action === "edit_frontmatter") {
    const data = issue.data as Record<string, unknown> | undefined;
    const patches = data?.patches;
    if (!isPatchArray(patches)) return [];
    return patches;
  }
  return [];
}
