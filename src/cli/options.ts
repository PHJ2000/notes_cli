import path from "node:path";
import type { Command } from "commander";
import { toPosixPath } from "../core/paths.js";

// Resolve only filesystem operations. Keep relative paths in reports and the original CLI hint.
export function vaultOptions(program: Command) {
  const { vault } = program.opts<{ vault: string }>();
  return { vault, vaultAbsPath: path.resolve(vault), rootForOutput: toPosixPath(vault) };
}
