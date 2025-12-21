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
    .description("Ensure <vault>/.notes exists")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runInit(vaultAbsPath);
      if (opts.format === "json") {
        // eslint-disable-next-line no-console
        console.log(JSON.stringify({ command: "init", ...result }, null, 2));
      }
    });
}

