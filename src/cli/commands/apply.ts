import fs from "node:fs/promises";
import path from "node:path";

import type { Command } from "commander";

import { applyPlan } from "../../core/applier.js";
import { ensureNotesDir } from "../../core/fsutil.js";

export type ApplyCliResult = {
  vaultAbsPath: string;
  filesChanged: number;
  patchesApplied: number;
  backupsWritten: number;
};

export async function runApply(vaultAbsPath: string): Promise<ApplyCliResult> {
  const dir = await ensureNotesDir(vaultAbsPath);
  const planPath = path.join(dir, "plan.json");
  const raw = await fs.readFile(planPath, "utf8");
  const plan = JSON.parse(raw);
  const result = await applyPlan(vaultAbsPath, plan, { backups: true });
  return { vaultAbsPath, ...result };
}

export function registerApplyCommand(program: Command): void {
  program
    .command("apply")
    .description("Apply .notes/plan.json safely (atomic + backup + precondition)")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runApply(vaultAbsPath);
      if (opts.format === "json") {
        // eslint-disable-next-line no-console
        console.log(JSON.stringify({ command: "apply", ...result }, null, 2));
      }
    });
}
