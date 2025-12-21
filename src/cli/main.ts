import path from "node:path";
import { fileURLToPath } from "node:url";

import { Command } from "commander";

import { registerApplyCommand } from "./commands/apply.js";
import { registerIndexCommand } from "./commands/index.js";
import { registerInitCommand } from "./commands/init.js";
import { registerLintCommand } from "./commands/lint.js";
import { registerPlanCommand } from "./commands/plan.js";
import { registerScanCommand } from "./commands/scan.js";

export type GlobalOptions = {
  vault?: string;
  format?: "json" | "text";
};

export function buildProgram(): Command {
  const program = new Command();
  program
    .name("notes")
    .description("Notes CLI (Obsidian profile) v0.1")
    .option("--vault <path>", "Vault path", process.cwd())
    .option("--format <format>", "Output format (json)", "text");

  registerInitCommand(program);
  registerScanCommand(program);
  registerLintCommand(program);
  registerPlanCommand(program);
  registerApplyCommand(program);
  registerIndexCommand(program);

  return program;
}

export async function main(argv = process.argv): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(argv);
}

const isDirectRun = fileURLToPath(import.meta.url) === path.resolve(process.argv[1] ?? "");
if (isDirectRun) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exitCode = 1;
  });
}

