import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/core/config.js";
import { stripUtf8Bom } from "../src/core/fsutil.js";
import { lintVault } from "../src/core/linter.js";
import { scanVault } from "../src/core/scanner.js";
import { compareString } from "../src/shared/stable.js";
import type { Issue } from "../src/shared/types.js";

function cmpSeverity(a: Issue["severity"], b: Issue["severity"]): number {
  const rank = (s: Issue["severity"]) => (s === "error" ? 0 : s === "warn" ? 1 : 2);
  return rank(a) - rank(b);
}

function cmpIssue(a: Issue, b: Issue): number {
  const spanA = a.span?.start ?? -1;
  const spanB = b.span?.start ?? -1;
  return (
    compareString(a.path, b.path) ||
    compareString(a.ruleId, b.ruleId) ||
    cmpSeverity(a.severity, b.severity) ||
    spanA - spanB ||
    compareString(a.message, b.message)
  );
}

describe("linter", () => {
  it("matches every inline tag and wiki fix to the original byte range", async () => {
    const vault = path.resolve("fixtures/vault_small");
    const config = await loadConfig(vault);
    const { notes } = await scanVault(vault, config, { rootForOutput: "." });
    const { issues } = await lintVault(vault, ".", notes, config);
    const rules = new Set<string>();
    for (const issue of issues) {
      if (issue.fix?.action !== "replace_span") continue;
      const { start, end } = issue.span!;
      const { before, after } = issue.fix.preview!;
      const { content } = stripUtf8Bom(await readFile(path.join(vault, issue.path)));
      expect(content.subarray(start, end).toString()).toBe(before);
      expect(issue.data).toEqual({ replacement: after });
      expect(after).not.toBe(before);
      rules.add(issue.ruleId);
    }
    expect(rules).toEqual(new Set(["TAG-001", "TAG-020", "LNK-020"]));
  });

  it("finds expected issues and fixes in vault_small", async () => {
    const vaultAbsPath = path.resolve("fixtures/vault_small");
    const rootForOutput = "vault_small";
    const config = await loadConfig(vaultAbsPath);
    const index = await scanVault(vaultAbsPath, config, { rootForOutput });
    const report = await lintVault(vaultAbsPath, rootForOutput, index.notes, config);

    const rules = new Set(report.issues.map((i) => i.ruleId));
    expect(rules).toContain("TAG-001");
    expect(rules).toContain("TAG-020");
    expect(rules).toContain("TAG-010");
    expect(rules).toContain("FM-010");
    expect(rules).toContain("LNK-020");
    expect(rules).toContain("LNK-010");
    expect(rules).toContain("LNK-040");
    expect(rules).toContain("AST-001");
    expect(rules).toContain("NAM-001");

    const nam = report.issues.find((i) => i.ruleId === "NAM-001");
    expect(nam).toMatchObject({
      path: "Inbox/Bad Name.md",
      fix: { canAutoFix: false, action: "none" },
    });

    const hasMissingAsset = report.issues.some((i) => i.ruleId === "AST-001" && i.severity === "error");
    expect(hasMissingAsset).toBe(true);

    for (let i = 1; i < report.issues.length; i++) {
      expect(cmpIssue(report.issues[i - 1]!, report.issues[i]!)).toBeLessThanOrEqual(0);
    }
  });
});
