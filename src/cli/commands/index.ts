import { vaultOptions } from "../options.js";
import { output } from "../output.js";
import path from "node:path";

import type { Command } from "commander";

import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { buildGraphIndex, buildTagsIndex } from "../../core/indexer.js";
import { scanConfiguredVault } from "../../core/scanner.js";

export type IndexResult = { vaultAbsPath: string; graphPath: string; tagsPath: string };

export async function runIndex(vaultAbsPath: string, rootForOutput: string): Promise<IndexResult> {
  const { config, index } = await scanConfiguredVault(vaultAbsPath, rootForOutput);
  const graph = buildGraphIndex(rootForOutput, index.notes);
  const tags = buildTagsIndex(rootForOutput, index.notes, config);
  const dir = await ensureNotesDir(vaultAbsPath);
  const graphPath = path.join(dir, "graph.json");
  const tagsPath = path.join(dir, "tags.json");
  await writeJsonFile(graphPath, graph);
  await writeJsonFile(tagsPath, tags);
  return { vaultAbsPath, graphPath, tagsPath };
}

export function registerIndexCommand(program: Command): void {
  program
    .command("index")
    .description("연결과 태그 인덱스를 갱신합니다.")
    .action(async () => {
      const { vaultAbsPath, rootForOutput } = vaultOptions(program);
      const result = await runIndex(vaultAbsPath, rootForOutput);
      output(program, "index", result, `연결  ${result.graphPath}\n태그  ${result.tagsPath}`);
    });
}
