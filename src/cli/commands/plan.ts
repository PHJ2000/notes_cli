import path from "node:path";
import type { Command } from "commander";
import { analyze } from "../../core/analysis.js";
import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { locked } from "../../core/transaction.js";
import { vaultOptions } from "../options.js";
import { output } from "../output.js";

export async function runPlan(root: string, label: string) {
  return locked(root, async () => {
    const dir = await ensureNotesDir(root);
    // Positions from an earlier lint run may refer to different bytes.
    const { issues, plan } = await analyze(root, label);
    await writeJsonFile(path.join(dir, "issues.json"), issues);
    const planPath = path.join(dir, "plan.json");
    await writeJsonFile(planPath, plan);
    return {
      vaultAbsPath: root,
      filesPlanned: plan.summary.filesToEdit,
      patches: plan.summary.totalPatches,
      planId: plan.planId,
      planPath,
    };
  });
}
export function registerPlanCommand(program: Command) {
  program
    .command("plan")
    .description("현재 원본을 다시 검사하고 적용 계획을 작성합니다.")
    .action(async () => {
      const { vault, vaultAbsPath, rootForOutput } = vaultOptions(program);
      const result = await runPlan(vaultAbsPath, rootForOutput);
      output(
        program,
        "plan",
        result,
        `수정 후보 ${result.filesPlanned}개 파일 · ${result.patches}곳\n${result.planPath}\n검토  notes apply --dry-run --vault "${vault}"`,
      );
    });
}
