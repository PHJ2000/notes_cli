import { describe, expect, it } from "vitest";
import path from "node:path";

import type { NotesConfig, NoteMeta } from "../src/shared/types.js";
import { readTextFileWithMeta } from "../src/core/fsutil.js";
import { parseNote } from "../src/core/parser.js";

const CONFIG: NotesConfig = {
  project: { include_globs: ["**/*.md"], exclude_globs: [] },
  profile: { name: "obsidian" },
  tags: { canonical: "frontmatter", style: "kebab", case: "lower", aliases: { ML: "machine-learning" } },
  links: { canonical: "wiki", validate_anchors: true, autofix_broken: false },
  assets: { assets_dir: "Assets" },
};

function metaFor(path: string, contentBytes: Buffer): NoteMeta {
  return {
    path,
    absPath: `vault/${path}`,
    mtimeMs: 0,
    size: contentBytes.length,
    encoding: "utf8",
    eol: "LF",
    hasFinalNewline: true,
    contentHash: "hash",
  };
}

describe("parser", () => {
  it("extracts frontmatter, headings, links, tags (with protected spans)", () => {
    const text =
      "---\n" +
      "title: Example\n" +
      "tags: [ML]\n" +
      "---\n" +
      "\n" +
      "# Heading\n" +
      "## Overview\n" +
      "## Overview\n" +
      "\n" +
      "Tags: #ML #Vector_DB #머신러닝\n" +
      "Inline code: `#Nope`\n" +
      "```txt\n" +
      "#ML\n" +
      "[[Nope]]\n" +
      "```\n" +
      "Links: [[Page#Section|Alias]] ![[Assets/x.png]] [OpenAI](https://openai.com) ![Img](Assets/img.png) <https://example.com>\n";

    const contentBytes = Buffer.from(text, "utf8");
    const parsed = parseNote({ config: CONFIG, meta: metaFor("Test.md", contentBytes), contentBytes, text });

    expect(parsed.frontmatter.exists).toBe(true);
    expect((parsed.frontmatter.data as Record<string, unknown>).title).toBe("Example");

    expect(parsed.headings.map((h) => ({ text: h.text, anchor: h.anchor }))).toEqual([
      { text: "Heading", anchor: "heading" },
      { text: "Overview", anchor: "overview" },
      { text: "Overview", anchor: "overview-1" },
    ]);

    const tags = parsed.inlineTags.map((t) => ({ raw: t.raw, normalized: t.normalized }));
    expect(tags).toContainEqual({ raw: "ML", normalized: "machine-learning" });
    expect(tags).toContainEqual({ raw: "Vector_DB", normalized: "vector-db" });
    expect(tags).toContainEqual({ raw: "머신러닝", normalized: "머신러닝" });
    expect(tags.map((t) => t.raw)).not.toContain("Nope");

    const wiki = parsed.links.find((l) => l.type === "wiki" && l.raw.startsWith("[["))!;
    expect(wiki).toMatchObject({
      type: "wiki",
      raw: "[[Page#Section|Alias]]",
      targetRaw: "Page",
      anchorRaw: "Section",
      aliasText: "Alias",
      embed: false,
    });

    const embed = parsed.links.find((l) => l.type === "wiki" && l.embed)!;
    expect(embed.raw).toBe("![[Assets/x.png]]");

    const image = parsed.links.find((l) => l.type === "image")!;
    expect(image.raw).toBe("![Img](Assets/img.png)");

    const autolink = parsed.links.find((l) => l.type === "autolink")!;
    expect(autolink.targetRaw).toBe("https://example.com");

    const mlTag = parsed.inlineTags.find((t) => t.raw === "ML")!;
    expect(contentBytes.subarray(mlTag.span.start, mlTag.span.end).toString("utf8")).toBe("#ML");
    expect(contentBytes.subarray(wiki.span.start, wiki.span.end).toString("utf8")).toBe(wiki.raw);
  });

  it("respects protected spans in fixtures/Notes/CodeBlock.md", async () => {
    const vaultAbsPath = path.resolve("fixtures/vault_small");
    const relPath = "Notes/CodeBlock.md";
    const { meta, contentBytes, text } = await readTextFileWithMeta(vaultAbsPath, relPath, "tmp/vault_run");

    const parsed = parseNote({ config: CONFIG, meta, contentBytes, text });

    expect(parsed.links).toEqual([]);

    expect(parsed.inlineTags.map((t) => ({ raw: t.raw, normalized: t.normalized }))).toEqual([
      { raw: "ML", normalized: "machine-learning" },
    ]);

    const tag = parsed.inlineTags[0]!;
    expect(contentBytes.subarray(tag.span.start, tag.span.end).toString("utf8")).toBe("#ML");
  });
});
