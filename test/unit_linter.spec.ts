import path from "node:path";

import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/core/config.js";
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
