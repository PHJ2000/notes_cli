import { output } from "../output.js";
import path from "node:path";

import type { Command } from "commander";

import { loadConfig } from "../../core/config.js";
import { ensureNotesDir, writeJsonFile } from "../../core/fsutil.js";
import { toPosixPath } from "../../core/paths.js";
import { buildGraphIndex, buildTagsIndex } from "../../core/indexer.js";
import { scanVault } from "../../core/scanner.js";

export type IndexResult = { vaultAbsPath: string; graphPath: string; tagsPath: string };

export async function runIndex(vaultAbsPath: string, rootForOutput: string): Promise<IndexResult> {
  const config = await loadConfig(vaultAbsPath);
  const index = await scanVault(vaultAbsPath, config, { rootForOutput });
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
      const opts = program.opts<{ vault: string; format: string }>();
      const vaultAbsPath = path.resolve(opts.vault);
      const result = await runIndex(vaultAbsPath, toPosixPath(opts.vault));
      output(program, "index", result, `연결  ${result.graphPath}\n태그  ${result.tagsPath}`);
    });
}
