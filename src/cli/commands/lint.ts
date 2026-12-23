import { vaultOptions } from "../options.js";
import { output } from "../output.js";
import path from "node:path";

import type { Command } from "commander";

import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { lintVault } from "../../core/linter.js";
import { scanConfiguredVault } from "../../core/scanner.js";

export type LintResult = { vaultAbsPath: string; issuesCount: number; issuesPath: string };

export async function runLint(vaultAbsPath: string, rootForOutput: string): Promise<LintResult> {
  const { config, index } = await scanConfiguredVault(vaultAbsPath, rootForOutput);
  const report = await lintVault(vaultAbsPath, rootForOutput, index.notes, config);
  const dir = await ensureNotesDir(vaultAbsPath);
  const issuesPath = path.join(dir, "issues.json");
  await writeJsonFile(issuesPath, report);
  return { vaultAbsPath, issuesCount: report.issues.length, issuesPath };
}

export function registerLintCommand(program: Command): void {
  program
    .command("lint")
    .description("문제 목록을 .notes/issues.json에 기록합니다.")
    .action(async () => {
      const { vaultAbsPath, rootForOutput } = vaultOptions(program);
      const result = await runLint(vaultAbsPath, rootForOutput);
      output(program, "lint", result, `점검 항목 ${result.issuesCount}개\n${result.issuesPath}`);
    });
}
