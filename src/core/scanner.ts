import path from "node:path";
import picomatch from "picomatch";
import type { IndexFile, NotesConfig, ParsedNote, RunInfo } from "../shared/types.js";
import { loadConfig } from "./config.js";
import { readTextFileWithMeta } from "./fsutil.js";
import { toPosixPath } from "./paths.js";
import { parseNote } from "./parser.js";
import { resolveAllLinks } from "./resolver.js";
import { under, walk, regular, safeRelative } from "./vault.js";

export type ScanOptions = { rootForOutput: string };

export async function scanConfiguredVault(root: string, rootForOutput: string) {
  const config = await loadConfig(root);
  const index = await scanVault(root, config, { rootForOutput });
  return { config, index };
}

export async function scanVault(root: string, config: NotesConfig, options: ScanOptions): Promise<IndexFile> {
  const opts = { dot: true, nonegate: true, noext: true, nocase: process.platform === "win32" };
  const include = picomatch(config.project.include_globs, opts);
  const exclude = picomatch(config.project.exclude_globs, opts);
  const paths = await walk(
    root,
    (rel) => /\.md$/i.test(rel) && include(rel),
    (rel) => exclude(rel),
  );
  if (paths.length > 20000) throw Error("한 번에 20,000개 이하의 노트를 검사할 수 있습니다.");
  const notes: ParsedNote[] = [];
  let total = 0;
  for (const rel of paths) {
    const { meta, contentBytes, text } = await readTextFileWithMeta(root, rel, options.rootForOutput);
    total += contentBytes.length;
    if (total > 256 * 1024 * 1024) throw Error("검사할 노트가 256 MiB를 넘었습니다. 범위를 줄여 주세요.");
    notes.push(parseNote({ config, meta, contentBytes, text }));
  }
  await resolveAttachments(root, notes, config.assets.assets_dir);
  const run: RunInfo = { version: "0.1", profile: "obsidian", root: options.rootForOutput, command: "scan" };
  return { run, notes: resolveAllLinks(notes, config) };
}
async function resolveAttachments(root: string, notes: ParsedNote[], assets: string) {
  const cache = new Map<string, boolean>();
  async function fileExists(rel: string) {
    if (!cache.has(rel)) {
      try {
        await regular(await under(root, rel));
        cache.set(rel, true);
      } catch {
        cache.set(rel, false);
      }
    }
    return cache.get(rel)!;
  }
  for (const note of notes) {
    for (const att of note.attachments) {
      let target = att.path;
      try {
        target = decodeURIComponent(target);
      } catch {
        /* literal percent */
      }
      target = toPosixPath(target);
      if (/^(?:\/|[a-zA-Z]:)/.test(target)) continue;
      const within = path.posix.join(path.posix.dirname(note.meta.path), target);
      const tries = [within, target];
      if (!target.includes("/")) tries.push(assets + "/" + target);
      for (const candidate of new Set(tries)) {
        if (await fileExists(candidate)) {
          att.path = safeRelative(candidate);
          att.exists = true;
          break;
        }
      }
    }
  }
}
