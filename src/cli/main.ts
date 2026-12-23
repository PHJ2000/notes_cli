import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command, Option } from "commander";
import { registerApplyCommand } from "./commands/apply.js";
import { registerIndexCommand } from "./commands/index.js";
import { registerInitCommand } from "./commands/init.js";
import { registerLintCommand } from "./commands/lint.js";
import { registerPathCommand } from "./commands/path.js";
import { registerPlanCommand } from "./commands/plan.js";
import { registerScanCommand } from "./commands/scan.js";
import { registerRelinkCommand } from "./commands/relink.js";
import { registerReviewCommand } from "./commands/review.js";
import { printable } from "./output.js";

export function buildProgram() {
  const program = new Command();
  program
    .name("notes")
    .version("1.0.0")
    .description("매듭 · 로컬 Markdown 보관함의 연결과 태그를 점검하고 수정합니다.")
    .option("--vault <path>", "보관함 폴더", process.cwd())
    .addOption(new Option("--format <format>", "결과 형식").choices(["text", "json"]).default("text"))
    .showHelpAfterError()
    .addHelpText(
      "after",
      "\n처음에는 notes review --vault <보관함> --out check.html 로 확인하세요.\n수정은 plan → apply --dry-run → apply 순서로 진행합니다.",
    );
  registerReviewCommand(program);
  registerRelinkCommand(program);
  registerInitCommand(program);
  registerScanCommand(program);
  registerLintCommand(program);
  registerPlanCommand(program);
  registerApplyCommand(program);
  registerIndexCommand(program);
  registerPathCommand(program);
  return program;
}
export async function main(argv = process.argv) {
  const program = buildProgram();
  try {
    await program.parseAsync(argv);
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    const message = printable(
      e.code === "ENOENT"
        ? "파일이나 보관함이 없습니다. 경로와 이전 명령의 실행 여부를 확인하세요."
        : e.code === "EEXIST"
          ? "같은 이름의 파일이 이미 있습니다. 새 경로를 지정하세요."
          : e.code === "EACCES"
            ? "읽기 또는 쓰기 권한이 없습니다."
            : (e.message ?? "작업을 마치지 못했습니다."),
    );
    console.error(program.opts().format === "json" ? JSON.stringify({ error: message }) : "매듭 · " + message);
    process.exitCode = 1;
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) void main();
