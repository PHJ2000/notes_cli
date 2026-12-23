import path from "node:path";
import type { Command } from "commander";
import { analyze } from "../../core/analysis.js";
import { snapshot } from "../../report/data.js";
import { render } from "../../report/page.js";
import { atomic, writeNew, MAX_REPORT } from "../../core/vault.js";
import { ensureNotesDir } from "../../core/fsutil.js";
import { vaultOptions } from "../options.js";
import { output } from "../output.js";
export async function review(root: string, label: string, outputFile?: string) {
  const a = await analyze(root, label);
  const data = await snapshot(root, path.basename(root) || "내 보관함", a);
  const html = render(data);
  if (Buffer.byteLength(html) > MAX_REPORT) throw Error("보고서가 96 MiB를 넘습니다. 검사 범위를 줄여 주세요.");
  let file;
  if (outputFile !== undefined) {
    if (!/\.html$/i.test(outputFile)) throw Error("새 HTML 파일 경로를 지정하세요.");
    file = path.resolve(outputFile);
    await writeNew(file, html);
  } else {
    file = path.join(await ensureNotesDir(root), "review.html");
    await atomic(file, html);
  }
  return {
    file,
    notes: data.notes.length,
    issues: data.items.length,
    errors: a.issues.summary.bySeverity.error,
    filesPlanned: data.edits,
    planId: data.planId,
  };
}
export function registerReviewCommand(program: Command) {
  program
    .command("review")
    .description("오프라인 HTML에서 수정 후보, 연결과 태그를 검토합니다.")
    .option("--out <html>", "보관함 내부의 결과 폴더 대신 새 HTML 파일에만 씁니다.")
    .action(async (opts: { out?: string }) => {
      const { vaultAbsPath, rootForOutput } = vaultOptions(program);
      const info = await review(vaultAbsPath, rootForOutput, opts.out);
      output(
        program,
        "review",
        info,
        `노트 ${info.notes}개 · 오류 ${info.errors}건 · 수정 후보 파일 ${info.filesPlanned}개\n보고서  ${info.file}`,
      );
    });
}
