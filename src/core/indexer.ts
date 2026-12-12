import type { GraphIndex, NotesConfig, ParsedNote, RunInfo, TagsIndex } from "../shared/types.js";
import { compareString } from "../shared/stable.js";
import { extractFrontmatterTagStrings, normalizeTag } from "./tags.js";

export function buildGraphIndex(rootForOutput: string, notes: ParsedNote[]): GraphIndex {
  const run: RunInfo = { version: "0.1", profile: "obsidian", root: rootForOutput, command: "index" };

  const nodes = [...notes]
    .map((n) => ({ id: n.id, path: n.meta.path, title: n.title }))
    .sort((a, b) => compareString(a.path, b.path));

  const edgeSet = new Set<string>();
  const broken: GraphIndex["broken"] = [];
  const ambiguous: GraphIndex["ambiguous"] = [];

  for (const note of notes) {
    for (const link of note.links) {
      if (link.type !== "wiki" && link.type !== "md") continue;
      const resolved = link.resolved;
      if (!resolved) continue;
      if (resolved.status === "ok") {
        const type = link.embed ? "embed" : link.type;
        edgeSet.add(JSON.stringify([note.id, resolved.noteId, type]));
      } else if (resolved.status === "broken") {
        broken.push({
          from: note.id,
          raw: link.raw,
          reason: resolved.reason,
          targetRaw: link.targetRaw.trim(),
        });
      } else if (resolved.status === "ambiguous") {
        ambiguous.push({
          from: note.id,
          raw: link.raw,
          targetRaw: link.targetRaw.trim(),
          candidates: resolved.candidates,
        });
      }
    }
  }

  const edges = [...edgeSet]
    .map((k) => {
      const [from, to, type] = JSON.parse(k) as [string, string, string];
      return { from, to, type };
    })
    .sort(
      (a, b) => compareString(a.from, b.from) || compareString(a.to, b.to) || compareString(a.type, b.type),
    );

  broken.sort(
    (a, b) => compareString(a.from, b.from) || compareString(a.reason, b.reason) || compareString(a.raw, b.raw),
  );
  ambiguous.sort(
    (a, b) =>
      compareString(a.from, b.from) || compareString(a.targetRaw, b.targetRaw) || compareString(a.raw, b.raw),
  );

  return { run, nodes, edges, broken, ambiguous };
}

export function buildTagsIndex(rootForOutput: string, notes: ParsedNote[], config: NotesConfig): TagsIndex {
  const run: RunInfo = { version: "0.1", profile: "obsidian", root: rootForOutput, command: "index" };

  const tagMap = new Map<string, Set<string>>();
  for (const note of notes) {
    const rawTags = extractFrontmatterTagStrings(note.frontmatter.data);
    for (const raw of rawTags) {
      const { normalized } = normalizeTag(raw, config);
      if (!normalized) continue;
      const set = tagMap.get(normalized) ?? new Set<string>();
      set.add(note.id);
      tagMap.set(normalized, set);
    }
  }

  const tags = [...tagMap.entries()]
    .map(([tag, notesSet]) => ({ tag, notes: [...notesSet].sort(compareString) }))
    .sort((a, b) => compareString(a.tag, b.tag));

  return { run, tags };
}
