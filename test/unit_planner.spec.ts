import { describe, expect, it } from "vitest";

import { buildPlan } from "../src/core/planner.js";
import type { Issue, IssuesFile, ParsedNote } from "../src/shared/types.js";

function note(notePath: string, contentHash = "hash"): ParsedNote {
  return {
    id: notePath,
    meta: {
      path: notePath,
      absPath: `tmp/vault_run/${notePath}`,
      mtimeMs: 0,
      size: 0,
      encoding: "utf8",
      eol: "LF",
      hasFinalNewline: true,
      contentHash,
    },
    title: notePath.replace(/\.md$/i, ""),
    frontmatter: { exists: false },
    headings: [],
    inlineTags: [],
    links: [],
    attachments: [],
  };
}

describe("planner", () => {
  it("sorts patches descending within an operation", () => {
    const notes = [note("A.md", "hash-a")];

    const issue: Issue = {
      ruleId: "FM-010",
      severity: "warn",
      noteId: "A.md",
      path: "A.md",
      message: "Edit frontmatter",
      fix: { canAutoFix: true, risk: "low", action: "edit_frontmatter" },
      data: {
        patches: [
          { span: { start: 1, end: 1 }, replacement: "a" },
          { span: { start: 10, end: 10 }, replacement: "b" },
        ],
      },
    };

    const issuesFile: IssuesFile = {
      run: { version: "0.1", profile: "obsidian", root: "tmp/vault_run", command: "lint" },
      summary: { bySeverity: { error: 0, warn: 1, info: 0 }, total: 1 },
      issues: [issue],
    };

    const plan = buildPlan("tmp/vault_run", notes, issuesFile);
    expect(plan.operations).toHaveLength(1);
    expect(plan.operations[0]?.patches.map((p) => p.span.start)).toEqual([10, 1]);
  });

  it("excludes files with overlapping patches", () => {
    const notes = [note("A.md", "hash-a")];

    const issues: Issue[] = [
      {
        ruleId: "TAG-001",
        severity: "warn",
        noteId: "A.md",
        path: "A.md",
        message: "Replace span 1",
        span: { start: 0, end: 5 },
        fix: { canAutoFix: true, risk: "low", action: "replace_span" },
        data: { replacement: "X" },
      },
      {
        ruleId: "TAG-020",
        severity: "warn",
        noteId: "A.md",
        path: "A.md",
        message: "Replace span 2",
        span: { start: 3, end: 4 },
        fix: { canAutoFix: true, risk: "low", action: "replace_span" },
        data: { replacement: "Y" },
      },
    ];

    const issuesFile: IssuesFile = {
      run: { version: "0.1", profile: "obsidian", root: "tmp/vault_run", command: "lint" },
      summary: { bySeverity: { error: 0, warn: 2, info: 0 }, total: 2 },
      issues,
    };

    const plan = buildPlan("tmp/vault_run", notes, issuesFile);
    expect(plan.operations).toEqual([]);
  });
});
