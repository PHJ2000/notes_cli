import { scanConfiguredVault } from "./scanner.js";
import { lintVault } from "./linter.js";
import { buildPlan } from "./planner.js";
import { buildGraphIndex, buildTagsIndex } from "./indexer.js";
export async function analyze(root: string, label: string) {
  const { config, index } = await scanConfiguredVault(root, label);
  const issues = await lintVault(root, label, index.notes, config);
  const plan = buildPlan(label, index.notes, issues);
  const graph = buildGraphIndex(label, index.notes);
  const tags = buildTagsIndex(label, index.notes, config);
  return { index, issues, plan, graph, tags };
}
export type Analysis = Awaited<ReturnType<typeof analyze>>;
