import { output } from "../output.js";
import type { Command } from "commander";
import path from "node:path";

import { ensureNotesDir } from "../../core/fsutil.js";

export type InitResult = { vaultAbsPath: string; notesDir: string };

export async function runInit(vaultAbsPath: string): Promise<InitResult> {
  const dir = await ensureNotesDir(vaultAbsPath);
  return { vaultAbsPath, notesDir: dir };
}

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .description("기존 보관함에 .notes 폴더를 만듭니다.")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runInit(vaultAbsPath);
      output(program, "init", result, `보관함  ${result.notesDir}`);
    });
}
