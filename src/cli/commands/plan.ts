import fs from "node:fs/promises";
import path from "node:path";

import type { Command } from "commander";

import { loadConfig } from "../../core/config.js";
import { ensureNotesDir, toPosixPath, writeJsonFile } from "../../core/fsutil.js";
import { lintVault } from "../../core/linter.js";
import { buildPlan } from "../../core/planner.js";
import { scanVault } from "../../core/scanner.js";

export type PlanResult = { vaultAbsPath: string; filesPlanned: number; planPath: string };

export async function runPlan(vaultAbsPath: string, rootForOutput: string): Promise<PlanResult> {
  const config = await loadConfig(vaultAbsPath);
  const index = await scanVault(vaultAbsPath, config, { rootForOutput });

  let issuesFile;
  const dir = await ensureNotesDir(vaultAbsPath);
  const issuesPath = path.join(dir, "issues.json");
  try {
    const issuesRaw = await fs.readFile(issuesPath, "utf8");
    issuesFile = JSON.parse(issuesRaw);
  } catch {
    issuesFile = await lintVault(vaultAbsPath, rootForOutput, index.notes, config);
    await writeJsonFile(issuesPath, issuesFile);
  }

  const plan = buildPlan(rootForOutput, index.notes, issuesFile);
  const planPath = path.join(dir, "plan.json");
  await writeJsonFile(planPath, plan);
  return { vaultAbsPath, filesPlanned: plan.summary.filesToEdit, planPath };
}

export function registerPlanCommand(program: Command): void {
  program
    .command("plan")
    .description("Build plan for autofixable issues and write .notes/plan.json")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runPlan(vaultAbsPath, toPosixPath(opts.vault));
      if (opts.format === "json") {
        // eslint-disable-next-line no-console
        console.log(JSON.stringify({ command: "plan", ...result }, null, 2));
      }
    });
}
