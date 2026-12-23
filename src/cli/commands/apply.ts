import path from "node:path";
import type { Command } from "commander";
import { analyze } from "../../core/analysis.js";
import { readBytes, readInternal } from "../../core/vault.js";
import { subset, prepare } from "../../core/applier.js";
import { writeComparison } from "../../report/recovery.js";
import {
  backupLabels as backup,
  currentLabels as current,
  copyOriginals,
  inspectRestore,
} from "../../core/recovery.js";
import { locked, applyChanges, history, restore } from "../../core/transaction.js";
import { stableJsonStringify } from "../../shared/stable.js";
import { toPosixPath } from "../../core/paths.js";
import { vaultOptions } from "../options.js";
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
      const result = await runApply(vaultOptions(program).vaultAbsPath, opts);
      output(
        program,
        "apply",
        result,
        `${result.preview ? "미리보기" : "적용"} · ${result.filesChanged}개 파일 · ${result.patchesApplied}곳\n${result.files.join("\n")}\n${!result.preview && result.filesChanged ? "복원 ID  " + result.planId : ""}`.trimEnd(),
      );
    });
  program
    .command("history")
    .description("현재 보관함의 백업과 복원 내역을 조회합니다.")
    .action(async () => {
      const items = await history(vaultOptions(program).vaultAbsPath);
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
    .option("--inspect", "백업과 현재 노트 상태를 파일별로 확인합니다. 쓰지 않습니다.")
    .option("--copy-to <folder>", "보관함 밖 기존 폴더에 원본 복사본을 새로 만듭니다. 기본은 미리보기입니다.")
    .option(
      "--compare <path>",
      "원본과 현재 노트의 차이를 보관함 밖 새 HTML 파일에 저장합니다. 본문 일부가 포함됩니다.",
    )
    .option("--file <path...>", "--copy-to 또는 --compare의 대상 노트를 선택합니다.")
    .option("--write", "검증 후 복원하거나 --copy-to로 지정한 곳에 복사합니다.")
    .action(
      async (
        id: string,
        opts: { write?: boolean; inspect?: boolean; compare?: string; copyTo?: string; file?: string[] },
      ) => {
        const root = vaultOptions(program).vaultAbsPath;
        if (opts.compare !== undefined) {
          if (opts.write || opts.inspect || opts.copyTo !== undefined)
            throw Error("--compare는 --write, --inspect, --copy-to와 함께 쓸 수 없습니다.");
          const result = await writeComparison(root, id, opts.compare, opts.file?.map(toPosixPath));
          output(
            program,
            "restore",
            result,
            [
              `비교 보고서 · ${result.count}개 파일 · 추가 편집 ${result.edited}개 · 비교 불가 ${result.unavailable}개`,
              result.path,
              "본문 일부가 담긴 평문 파일입니다. 보관함은 변경하지 않았습니다.",
            ].join("\n"),
          );
          return;
        }
        if (opts.inspect && (opts.write || opts.copyTo !== undefined || opts.file))
          throw Error("--inspect는 다른 복원 옵션과 함께 쓸 수 없습니다.");
        if (opts.file && opts.copyTo === undefined)
          throw Error("파일 선택은 --copy-to 또는 --compare와 함께 사용하세요.");
        if (opts.inspect) {
          const result = await inspectRestore(root, id);
          output(
            program,
            "restore",
            result,
            [
              `복원 점검 · ${result.count}개 파일 · 적용 상태 ${result.pending}개`,
              ...result.items.map((f) => `백업 ${backup[f.backup]} · 현재 ${current[f.current]}  ${f.file}`),
              result.writeLock
                ? "쓰기 잠금 확인 · 작업이 끝난 뒤 다시 점검하세요."
                : result.canRestore
                  ? "내용 검증 통과 · 실제 복원 전에 다시 검증합니다."
                  : "전체 복원 중단 · 현재 노트를 보존하세요.",
              result.canCopy
                ? "원본 사본은 --copy-to로 확인하세요."
                : "정상 백업만 --copy-to와 --file로 선택하세요.",
            ].join("\n"),
          );
          return;
        }
        if (opts.copyTo !== undefined) {
          const result = await copyOriginals(
            root,
            id,
            opts.copyTo,
            !!opts.write,
            opts.file?.map(toPosixPath),
          );
          output(
            program,
            "restore",
            result,
            [
              `원본 복사 ${result.preview ? "미리보기" : "완료"} · ${result.count}개 파일 · ${result.bytes}바이트`,
              ...result.files,
              result.directory ? "복사본  " + result.directory : "저장할 상위 폴더  " + result.parent,
              result.preview
                ? "새 하위 폴더에 복사하려면 --write를 붙이세요."
                : "보관함과 복원 기록은 그대로입니다.",
            ].join("\n"),
          );
          return;
        }
        const result = await restore(root, id, !!opts.write);
        output(
          program,
          "restore",
          result,
          `${result.preview ? "복원 미리보기" : "복원 완료"} · ${result.count}개 파일\n${result.files.join("\n")}\n${result.preview ? "실제 복원 시 --write를 붙이세요." : ""}`.trimEnd(),
        );
      },
    );
}
