import { output } from "../output.js";
import path from "node:path";

import type { Command } from "commander";

import { loadConfig } from "../../core/config.js";
import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { toPosixPath } from "../../core/paths.js";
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
    .description("Markdown 노트와 메타데이터를 검사합니다.")
    .action(async () => {
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runScan(vaultAbsPath, toPosixPath(opts.vault));
      output(program, "scan", result, `노트 ${result.notesCount}개\n${result.indexPath}`);
    });
}
