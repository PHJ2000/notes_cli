import path from "node:path";

import type { Command } from "commander";

import { loadConfig } from "../../core/config.js";
import { ensureNotesDir, toPosixPath, writeJsonFile } from "../../core/fsutil.js";
import { scanVault } from "../../core/scanner.js";

export type ScanResult = { vaultAbsPath: string; notesCount: number; indexPath: string };

export async function runScan(vaultAbsPath: string, rootForOutput: string): Promise<ScanResult> {
  const config = await loadConfig(vaultAbsPath);
  const index = await scanVault(vaultAbsPath, config, { rootForOutput });
  const dir = await ensureNotesDir(vaultAbsPath);
  const indexPath = path.join(dir, "index.json");
  await writeJsonFile(indexPath, index);
  return { vaultAbsPath, notesCount: index.notes.length, indexPath };
}

export function registerScanCommand(program: Command): void {
  program
    .command("scan")
    .description("Scan vault and write .notes/index.json")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runScan(vaultAbsPath, toPosixPath(opts.vault));
      if (opts.format === "json") {
        // eslint-disable-next-line no-console
        console.log(JSON.stringify({ command: "scan", ...result }, null, 2));
      }
    });
}
