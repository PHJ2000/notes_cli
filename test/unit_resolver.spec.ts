import { describe, expect, it } from "vitest";

import type { Link, NotesConfig, ParsedNote } from "../src/shared/types.js";
import { resolveAllLinks } from "../src/core/resolver.js";

const CONFIG: NotesConfig = {
  project: { include_globs: ["**/*.md"], exclude_globs: [] },
  profile: { name: "obsidian" },
  tags: { canonical: "frontmatter", style: "kebab", case: "lower", aliases: {} },
  links: { canonical: "wiki", validate_anchors: true, autofix_broken: false },
  assets: { assets_dir: "Assets" },
};

function wiki(raw: string): Link {
  const inner = raw.replace(/^!\[\[|\]\]$/g, "").replace(/^\[\[/, "");
  const embed = raw.startsWith("![[") || raw.startsWith("![["); // defensive
  const [beforeAlias, aliasText] = inner.split("|");
  const [targetRaw, anchorRaw] = (beforeAlias ?? "").split("#");
  return {
    type: "wiki",
    raw,
    targetRaw: targetRaw ?? "",
    anchorRaw: anchorRaw ?? null,
    aliasText: aliasText ?? null,
    embed,
    span: { start: 0, end: 0 },
  };
}

function note(notePath: string, links: Link[] = [], options: Partial<Pick<ParsedNote, "title" | "headings" | "frontmatter">> = {}): ParsedNote {
  const title = options.title ?? notePath.replace(/\.md$/i, "");
  return {
    id: notePath,
    meta: {
      path: notePath,
      absPath: `vault/${notePath}`,
      mtimeMs: 0,
      size: 0,
      encoding: "utf8",
      eol: "LF",
      hasFinalNewline: true,
      contentHash: "hash",
    },
    title,
    frontmatter: options.frontmatter ?? { exists: false },
    headings: options.headings ?? [],
    links,
    inlineTags: [],
    attachments: [],
  };
}

describe("resolver", () => {
  it("resolves by note name and detects missing", () => {
    const notes = [
      note("A.md", [wiki("[[B]]")]),
      note("B.md"),
    ];
    const resolved = resolveAllLinks(notes, CONFIG);
    expect(resolved[0].links[0]?.resolved).toMatchObject({ status: "ok", noteId: "B.md", path: "B.md" });

    const missing = resolveAllLinks([note("A.md", [wiki("[[Missing]]")])], CONFIG);
    expect(missing[0].links[0]?.resolved).toMatchObject({ status: "broken", reason: "missing_note" });
  });

  it("detects ambiguous targets", () => {
    const notes = [
      note("X/B.md"),
      note("Y/B.md"),
      note("A.md", [wiki("[[B]]")]),
    ];
    const resolved = resolveAllLinks(notes, CONFIG);
    const r = resolved[2].links[0]?.resolved;
    expect(r?.status).toBe("ambiguous");
    if (r?.status === "ambiguous") {
      expect(r.candidates.map((c) => c.path)).toEqual(["X/B.md", "Y/B.md"]);
    }
  });

  it("resolves path-like targets", () => {
    const notes = [
      note("Folder/Note.md"),
      note("A.md", [wiki("[[Folder/Note]]")]),
    ];
    const resolved = resolveAllLinks(notes, CONFIG);
    expect(resolved[1].links[0]?.resolved).toMatchObject({ status: "ok", path: "Folder/Note.md" });
  });

  it("validates anchors when enabled", () => {
    const notes = [
      note("B.md", [], { headings: [{ level: 1, text: "Section", anchor: "section" }] }),
      note("A.md", [wiki("[[B#Missing]]"), wiki("[[B#Section]]")]),
    ];
    const resolved = resolveAllLinks(notes, CONFIG);
    expect(resolved[1].links[0]?.resolved).toMatchObject({ status: "broken", reason: "missing_anchor" });
    expect(resolved[1].links[1]?.resolved).toMatchObject({ status: "ok", path: "B.md", anchor: "section" });
  });
});
