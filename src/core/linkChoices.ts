import path from "node:path";
import type { Link, ParsedNote } from "../shared/types.js";
import { sha256Hex } from "./fsutil.js";
import { normalizePathKey, slugifyObsidianHeading } from "./resolver.js";

type Option = { target: string; preview: string };
export type LinkMenu = { id: string; sequence: number; options: Option[] };
export type Menu = LinkMenu & { note: ParsedNote; link: Link; position: number };
export type Choice = Menu & Option;

// Rebuild all choices from the local scan. A downloaded file never supplies
// patch text, byte offsets, or a filesystem path to open.
export function linkMenus(root: string, notes: ParsedNote[]) {
  const index = new Map(notes.map((note) => [note.id, note]));
  const paths = new Map<string, number>();
  const headings = new Map<string, Set<string>>();
  for (const note of notes) {
    const key = normalizePathKey(note.id);
    paths.set(key, (paths.get(key) ?? 0) + 1);
    headings.set(note.id, new Set(note.headings.map((h) => h.anchor)));
  }
  const menus = new Map<string, Menu>();
  for (const note of notes) {
    let heading = 0,
      sequence = 0;
    for (const [position, link] of note.links.entries()) {
      if (link.type !== "wiki") continue;
      sequence++;
      if (link.resolved?.status !== "ambiguous" || link.raw.length >= 480) continue;
      while (heading < note.headings.length && (note.headings[heading].span?.end ?? 0) <= link.span.start)
        heading++;
      const range = note.headings[heading]?.span;
      if (range && range.start < link.span.end) continue;
      const anchor = link.anchorRaw?.trim();
      const options: Option[] = [];
      for (const { noteId: target } of link.resolved.candidates) {
        if (paths.get(normalizePathKey(target)) !== 1 || /[\[\]#|^%`<>]/.test(target)) continue;
        if (anchor && !headings.get(target)?.has(slugifyObsidianHeading(anchor))) continue;
        const relative = path.posix.relative(path.posix.dirname(note.id), target);
        // The resolver treats ./ and ../ as exact paths even when a title or
        // alias is identical to another note's filename.
        const destination = relative.startsWith("../") ? relative : "./" + relative;
        const prefix = link.embed ? "![[" : "[[";
        const preview = prefix + destination + link.raw.slice(prefix.length + link.targetRaw.length);
        if (preview !== link.raw) options.push({ target, preview });
      }
      if (!options.length) continue;
      const id = sha256Hex(
        Buffer.from(
          JSON.stringify([
            "maedeup-links/1",
            path.resolve(root),
            note.id,
            note.meta.contentHash,
            link.span.start,
            options.map(({ target, preview }) => [target, preview, index.get(target)!.meta.contentHash]),
          ]),
        ),
      );
      menus.set(id, { id, sequence, options, note, link, position });
    }
  }
  return menus;
}
