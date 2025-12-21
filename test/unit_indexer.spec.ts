import { describe, expect, it } from "vitest";

import type { NotesConfig, ParsedNote } from "../src/shared/types.js";
import { buildGraphIndex, buildTagsIndex } from "../src/core/indexer.js";

const CONFIG: NotesConfig = {
  project: { include_globs: ["**/*.md"], exclude_globs: [] },
  profile: { name: "obsidian" },
  tags: { canonical: "frontmatter", style: "kebab", case: "lower", aliases: { ML: "machine-learning" } },
  links: { canonical: "wiki", validate_anchors: true, autofix_broken: false },
  assets: { assets_dir: "Assets" },
};

function note(path: string, partial: Partial<ParsedNote> = {}): ParsedNote {
  return {
    id: path,
    meta: {
      path,
      absPath: `vault/${path}`,
      mtimeMs: 0,
      size: 0,
      encoding: "utf8",
      eol: "LF",
      hasFinalNewline: true,
      contentHash: "hash",
    },
    title: path.replace(/\.md$/i, ""),
    frontmatter: { exists: false, ...(partial.frontmatter ?? {}) },
    headings: partial.headings ?? [],
    inlineTags: partial.inlineTags ?? [],
    links: partial.links ?? [],
    attachments: partial.attachments ?? [],
  };
}

describe("indexer", () => {
  it("builds deterministic graph and tags indexes", () => {
    const notes: ParsedNote[] = [
      note("A.md", {
        frontmatter: { exists: true, data: { tags: ["ML", "deep_learning"] } },
        links: [
          {
            type: "wiki",
            raw: "[[B]]",
            targetRaw: "B",
            anchorRaw: null,
            aliasText: null,
            embed: false,
            span: { start: 0, end: 0 },
            resolved: { status: "ok", noteId: "B.md", path: "B.md", anchor: null },
          },
          {
            type: "wiki",
            raw: "[[Missing]]",
            targetRaw: "Missing",
            anchorRaw: null,
            aliasText: null,
            embed: false,
            span: { start: 0, end: 0 },
            resolved: { status: "broken", reason: "missing_note", candidates: [] },
          },
          {
            type: "wiki",
            raw: "[[Amb]]",
            targetRaw: "Amb",
            anchorRaw: null,
            aliasText: null,
            embed: false,
            span: { start: 0, end: 0 },
            resolved: {
              status: "ambiguous",
              candidates: [
                { noteId: "X.md", path: "X.md", title: "X", score: 1 },
                { noteId: "Y.md", path: "Y.md", title: "Y", score: 1 },
              ],
            },
          },
        ],
      }),
      note("B.md", { frontmatter: { exists: true, data: { tag: ["Vector_DB"] } } }),
    ];

    const graph = buildGraphIndex("vault", notes);
    expect(graph.edges).toEqual([{ from: "A.md", to: "B.md", type: "wiki" }]);
    expect(graph.broken).toMatchObject([{ from: "A.md", reason: "missing_note", targetRaw: "Missing" }]);
    expect(graph.ambiguous[0]?.candidates.map((c) => c.path)).toEqual(["X.md", "Y.md"]);

    const tags = buildTagsIndex("vault", notes, CONFIG);
    expect(tags.tags).toEqual([
      { tag: "deep-learning", notes: ["A.md"] },
      { tag: "machine-learning", notes: ["A.md"] },
      { tag: "vector-db", notes: ["B.md"] },
    ]);
  });
});
