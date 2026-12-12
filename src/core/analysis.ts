import { loadConfig } from "./config.js";
import { scanVault } from "./scanner.js";
import { lintVault } from "./linter.js";
import { buildPlan } from "./planner.js";
import { buildGraphIndex, buildTagsIndex } from "./indexer.js";
export async function analyze(root: string, label: string) {
  const config = await loadConfig(root);
  const index = await scanVault(root, config, { rootForOutput: label });
  const issues = await lintVault(root, label, index.notes, config);
  const plan = buildPlan(label, index.notes, issues);
  const graph = buildGraphIndex(label, index.notes);
  const tags = buildTagsIndex(label, index.notes, config);
  return { index, issues, plan, graph, tags };
}
export type Analysis = Awaited<ReturnType<typeof analyze>>;
