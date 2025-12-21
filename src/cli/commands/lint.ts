import path from "node:path";

import type { Command } from "commander";

import { loadConfig } from "../../core/config.js";
import { ensureNotesDir, toPosixPath, writeJsonFile } from "../../core/fsutil.js";
import { lintVault } from "../../core/linter.js";
import { scanVault } from "../../core/scanner.js";

export type LintResult = { vaultAbsPath: string; issuesCount: number; issuesPath: string };

export async function runLint(vaultAbsPath: string, rootForOutput: string): Promise<LintResult> {
  const config = await loadConfig(vaultAbsPath);
  const index = await scanVault(vaultAbsPath, config, { rootForOutput });
  const report = await lintVault(vaultAbsPath, rootForOutput, index.notes, config);
  const dir = await ensureNotesDir(vaultAbsPath);
  const issuesPath = path.join(dir, "issues.json");
  await writeJsonFile(issuesPath, report);
  return { vaultAbsPath, issuesCount: report.issues.length, issuesPath };
}

export function registerLintCommand(program: Command): void {
  program
    .command("lint")
    .description("Run linter and write .notes/issues.json")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runLint(vaultAbsPath, toPosixPath(opts.vault));
      if (opts.format === "json") {
        // eslint-disable-next-line no-console
        console.log(JSON.stringify({ command: "lint", ...result }, null, 2));
      }
    });
}
