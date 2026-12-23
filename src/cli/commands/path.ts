import type { Command } from "commander";
import { connections, pathsFrom } from "../../core/connections.js";
import { buildGraphIndex } from "../../core/indexer.js";
import { scanConfiguredVault } from "../../core/scanner.js";
import { vaultOptions } from "../options.js";
import { output } from "../output.js";

export function registerPathCommand(program: Command) {
  program
    .command("path <start> <end>")
    .description("두 노트의 상대 경로로 가장 짧은 연결을 찾습니다. 파일을 쓰지 않습니다.")
    .option("--both-ways", "들어오는 링크도 거슬러 이동합니다.")
    .action(async (start: string, end: string, flags: { bothWays?: boolean }) => {
      const { vaultAbsPath, rootForOutput } = vaultOptions(program);
      const { index } = await scanConfiguredVault(vaultAbsPath, rootForOutput);
      const notes = connections(buildGraphIndex(rootForOutput, index.notes));
      const bothWays = Boolean(flags.bothWays);
      const path = pathsFrom(notes, start, bothWays)(end);
      const hops = path.length ? path.length - 1 : null;
      const lines = path.map((file, i) => {
        if (i === 0) return file;
        return (notes.get(path[i - 1])!.to.includes(file) ? "→ " : "← ") + file;
      });
      output(
        program,
        "path",
        { start, end, bothWays, hops, path },
        hops === null
          ? "두 노트를 잇는 경로가 없습니다."
          : ["가장 짧은 경로 · 링크 " + hops + "개", ...lines].join("\n"),
      );
    });
}
