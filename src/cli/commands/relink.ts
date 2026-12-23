import path from "node:path";
import type { Command } from "commander";
import { relink } from "../../core/relink.js";
import { MAX_REPORT, readBytes } from "../../core/vault.js";
import { vaultOptions } from "../options.js";
import { output } from "../output.js";

export function registerRelinkCommand(program: Command) {
  program
    .command("relink")
    .description("보고서에서 직접 고른 위키 링크 목적지를 검증합니다. 기본은 미리보기입니다.")
    .requiredOption("--selection <json>", "보고서에서 받은 링크 JSON을 지정합니다.")
    .option("--write", "선택한 링크만 원본을 백업한 뒤 변경합니다.")
    .action(async (opts: { selection: string; write?: boolean }) => {
      const { vaultAbsPath } = vaultOptions(program);
      const { bytes } = await readBytes(path.resolve(opts.selection), MAX_REPORT);
      let selection: unknown;
      try {
        selection = JSON.parse(bytes.toString());
      } catch {
        throw Error("보고서에서 받은 링크 JSON을 확인하세요.");
      }
      const result = await relink(vaultAbsPath, selection, !!opts.write);
      output(
        program,
        "relink",
        result,
        [
          `링크 ${result.preview ? "미리보기" : "변경 완료"} · ${result.filesChanged}개 파일 · ${result.patchesApplied}곳`,
          ...result.links.map((link) => `${link.file}  ${link.before} → ${link.after}`),
          result.preview ? "확인한 링크를 적용하려면 --write를 붙이세요." : "복원 ID  " + result.planId,
        ].join("\n"),
      );
    });
}
