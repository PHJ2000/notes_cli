import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { Plan } from "../src/shared/types.js";
import { applyPlan } from "../src/core/applier.js";
import { ensureDir, stripUtf8Bom } from "../src/core/fsutil.js";
import { findFrontmatterBounds } from "../src/core/span.js";

function sha256Hex(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

describe("applier", () => {
  it("applies patches atomically and preserves BOM/CRLF", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "notes-cli-applier-"));
    const vaultAbsPath = path.join(root, "vault");
    await ensureDir(vaultAbsPath);

    const relPath = "Note.md";
    const absPath = path.join(vaultAbsPath, relPath);

    const content =
      "---\r\n" +
      "title: Note\r\n" +
      "---\r\n" +
      "\r\n" +
      "Hello #ML\r\n";

    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const originalBytes = Buffer.concat([bom, Buffer.from(content, "utf8")]);
    await fs.writeFile(absPath, originalBytes);

    const { content: contentBytes } = stripUtf8Bom(originalBytes);
    const hash = sha256Hex(contentBytes);
    const bounds = findFrontmatterBounds(contentBytes, "CRLF");
    expect(bounds).toBeTruthy();

    const insertion = `tags:\r\n  - machine-learning\r\n`;
    const plan: Plan = {
      planId: "test-plan",
      profile: "obsidian",
      root: "vault",
      operations: [
        {
          opId: "op-1",
          type: "edit_text",
          filePath: relPath,
          precondition: { contentHash: hash },
          patches: [
            {
              span: { start: bounds!.closingDelimiterStart, end: bounds!.closingDelimiterStart },
              replacement: insertion,
            },
          ],
          risk: "low",
          reason: { ruleId: "TAG-010", issueRef: "issue" },
        },
      ],
      summary: { filesToEdit: 1, totalPatches: 1, riskCounts: { low: 1 } },
    };

    const result = await applyPlan(vaultAbsPath, plan, { backups: true });
    expect(result.filesChanged).toBe(1);
    expect(result.backupsWritten).toBe(1);
    expect(result.patchesApplied).toBe(1);

    const updated = await fs.readFile(absPath);
    expect(updated.subarray(0, 3).equals(bom)).toBe(true);

    for (let i = 3; i < updated.length; i++) {
      if (updated[i] === 0x0a) expect(updated[i - 1]).toBe(0x0d);
    }

    const backupPath = path.join(vaultAbsPath, ".notes", "backup", plan.planId, relPath);
    const backupBytes = await fs.readFile(backupPath);
    expect(backupBytes.equals(originalBytes)).toBe(true);
  });

  it("preserves no-final-newline", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "notes-cli-applier-"));
    const vaultAbsPath = path.join(root, "vault");
    await ensureDir(vaultAbsPath);

    const relPath = "NoNewline.md";
    const absPath = path.join(vaultAbsPath, relPath);

    const originalContent = Buffer.from("Hello", "utf8"); // intentionally no trailing newline
    await fs.writeFile(absPath, originalContent);

    const hash = sha256Hex(originalContent);
    const plan: Plan = {
      planId: "no-newline",
      profile: "obsidian",
      root: "vault",
      operations: [
        {
          opId: "op",
          type: "edit_text",
          filePath: relPath,
          precondition: { contentHash: hash },
          patches: [{ span: { start: originalContent.length, end: originalContent.length }, replacement: "\n" }],
          risk: "low",
          reason: { ruleId: "TEST", issueRef: "issue" },
        },
      ],
      summary: { filesToEdit: 1, totalPatches: 1, riskCounts: { low: 1 } },
    };

    await applyPlan(vaultAbsPath, plan, { backups: true });
    const updated = await fs.readFile(absPath);
    expect(updated[updated.length - 1]).not.toBe(0x0a);
  });

  it("fails on precondition mismatch", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "notes-cli-applier-"));
    const vaultAbsPath = path.join(root, "vault");
    await ensureDir(vaultAbsPath);
    await fs.writeFile(path.join(vaultAbsPath, "Note.md"), "Hello\n", "utf8");

    const plan: Plan = {
      planId: "bad",
      profile: "obsidian",
      root: "vault",
      operations: [
        {
          opId: "op",
          type: "edit_text",
          filePath: "Note.md",
          precondition: { contentHash: "deadbeef" },
          patches: [{ span: { start: 0, end: 0 }, replacement: "X" }],
          risk: "low",
          reason: { ruleId: "TAG-001", issueRef: "issue" },
        },
      ],
      summary: { filesToEdit: 1, totalPatches: 1, riskCounts: { low: 1 } },
    };

    await expect(applyPlan(vaultAbsPath, plan)).rejects.toThrow(/Precondition failed/);
  });
});
