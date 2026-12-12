import path from "node:path";
import type { Command } from "commander";
import { analyze } from "../../core/analysis.js";
import { readBytes, readInternal } from "../../core/vault.js";
import { subset, prepare } from "../../core/applier.js";
import { locked, applyChanges, history, restore } from "../../core/transaction.js";
import { stableJsonStringify } from "../../shared/stable.js";
import { toPosixPath } from "../../core/fsutil.js";
import { output } from "../output.js";

type Choices = { dryRun?: boolean; file?: string[]; selection?: string };
export async function runApply(root: string, options: Choices = {}) {
  async function run() {
    const raw = await readInternal(root, "plan.json");
    const prior = JSON.parse(raw.toString());
    if (typeof prior?.root !== "string" || path.resolve(prior.root) !== path.resolve(root))
      throw Error("이 보관함에서 notes plan을 다시 실행하세요.");
    const { plan } = await analyze(root, prior.root);
    if (stableJsonStringify(plan) !== stableJsonStringify(prior))
      throw Error("계획 또는 원본이 달라졌습니다. notes plan으로 다시 검사하세요.");
    let paths = options.file?.map(toPosixPath);
    if (options.selection) {
      if (paths) throw Error("--file과 --selection 중 하나만 사용하세요.");
      const data = JSON.parse((await readBytes(path.resolve(options.selection))).bytes.toString());
      if (
        data?.format !== "maedeup/1" ||
        data.planId !== plan.planId ||
        !Array.isArray(data.files) ||
        !data.files.every((s: unknown) => typeof s === "string")
      )
        throw Error("검토 파일이 현재 계획과 일치하지 않습니다.");
      paths = data.files;
    }
    const selected = subset(plan, paths);
    const { changes, patchesApplied } = await prepare(root, selected);
    const backupsWritten = options.dryRun ? 0 : await applyChanges(root, selected.planId, changes);
    return {
      vaultAbsPath: root,
      preview: !!options.dryRun,
      filesChanged: changes.length,
      patchesApplied,
      backupsWritten,
      planId: selected.planId,
      files: changes.map((c) => c.file),
    };
  }
  return options.dryRun ? run() : locked(root, run);
}
export function registerApplyCommand(program: Command) {
  program
    .command("apply")
    .description("검토한 계획을 검증한 뒤 백업과 함께 적용합니다.")
    .option("--dry-run", "쓰기 없이 대상과 변경 건수를 확인합니다.")
    .option("--file <path...>", "선택한 보관함 상대 경로에만 적용합니다.")
    .option("--selection <json>", "보고서에서 내려받은 검토 목록을 사용합니다.")
    .action(async (opts: Choices) => {
      const result = await runApply(path.resolve(program.opts().vault), opts);
      output(
        program,
        "apply",
        result,
        `${result.preview ? "미리보기" : "적용"} · ${result.filesChanged}개 파일 · ${result.patchesApplied}곳\n${result.files.join("\n")}\n${result.backupsWritten ? "복원 ID  " + result.planId : ""}`.trimEnd(),
      );
    });
  program
    .command("history")
    .description("현재 보관함의 백업과 복원 내역을 조회합니다.")
    .action(async () => {
      const items = await history(path.resolve(program.opts().vault));
      output(
        program,
        "history",
        { items },
        items.map((r) => `${r.at} · ${r.state} · ${r.count}개 파일\n${r.planId}`).join("\n") ||
          "내역이 없습니다.",
      );
    });
  program
    .command("restore <id>")
    .description("원본으로 되돌릴 수 있는 노트를 확인합니다.")
    .option("--write", "검증 후 원본으로 되돌립니다.")
    .action(async (id: string, opts: { write?: boolean }) => {
      const result = await restore(path.resolve(program.opts().vault), id, !!opts.write);
      output(
        program,
        "restore",
        result,
        `${result.preview ? "복원 미리보기" : "복원 완료"} · ${result.count}개 파일\n${result.files.join("\n")}\n${result.preview ? "실제 복원 시 --write를 붙이세요." : ""}`.trimEnd(),
      );
    });
}
