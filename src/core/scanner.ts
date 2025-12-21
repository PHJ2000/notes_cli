import fs from "node:fs/promises";
import path from "node:path";

import fg from "fast-glob";

import type { IndexFile, NotesConfig, ParsedNote, RunInfo } from "../shared/types.js";
import { compareString } from "../shared/stable.js";
import { readTextFileWithMeta } from "./fsutil.js";
import { parseNote } from "./parser.js";
import { resolveAllLinks } from "./resolver.js";

export type ScanOptions = {
  rootForOutput: string;
};

export async function scanVault(
  vaultAbsPath: string,
  config: NotesConfig,
  options: ScanOptions,
): Promise<IndexFile> {
  const relPaths = await fg(config.project.include_globs, {
    cwd: vaultAbsPath,
    onlyFiles: true,
    dot: true,
    unique: true,
    ignore: config.project.exclude_globs,
  });
  relPaths.sort(compareString);

  const notes: ParsedNote[] = [];
  for (const relPath of relPaths) {
    const { meta, contentBytes, text } = await readTextFileWithMeta(vaultAbsPath, relPath, options.rootForOutput);
    const parsed = parseNote({ config, meta, contentBytes, text });
    notes.push(parsed);
  }

  await hydrateAttachmentExistence(vaultAbsPath, notes);

  const resolvedNotes = resolveAllLinks(notes, config);
  const run: RunInfo = { version: "0.1", profile: "obsidian", root: options.rootForOutput, command: "scan" };
  return { run, notes: resolvedNotes.sort((a, b) => compareString(a.meta.path, b.meta.path)) };
}

async function hydrateAttachmentExistence(vaultAbsPath: string, notes: ParsedNote[]): Promise<void> {
  const unique = new Map<string, boolean>();
  for (const note of notes) {
    for (const att of note.attachments) {
      unique.set(att.path, false);
    }
  }

  await Promise.all(
    [...unique.keys()].map(async (p) => {
      const abs = path.join(vaultAbsPath, p);
      try {
        await fs.stat(abs);
        unique.set(p, true);
      } catch {
        unique.set(p, false);
      }
    }),
  );

  for (const note of notes) {
    for (const att of note.attachments) {
      att.exists = unique.get(att.path) ?? false;
    }
  }
}
