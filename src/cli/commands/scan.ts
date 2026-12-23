import { vaultOptions } from "../options.js";
import { output } from "../output.js";
import path from "node:path";

import type { Command } from "commander";

import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { scanConfiguredVault } from "../../core/scanner.js";

export type ScanResult = { vaultAbsPath: string; notesCount: number; indexPath: string };

export async function runScan(vaultAbsPath: string, rootForOutput: string): Promise<ScanResult> {
  const { index } = await scanConfiguredVault(vaultAbsPath, rootForOutput);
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
      const { vaultAbsPath, rootForOutput } = vaultOptions(program);
      const result = await runScan(vaultAbsPath, rootForOutput);
      output(program, "scan", result, `노트 ${result.notesCount}개\n${result.indexPath}`);
    });
}
