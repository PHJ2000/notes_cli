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
    eol: contentBytes.includes("\r\n") ? "CRLF" : "LF",
    hasFinalNewline: contentBytes.at(-1) === 10,
    contentHash: "hash",
  };
}

describe("frontmatter byte positions", () => {
  function parse(text: string) {
    const contentBytes = Buffer.from(text);
    return parseNote({ config: CONFIG, meta: metaFor("폴더\\문서.md", contentBytes), contentBytes, text });
  }

  it("keeps headings, reference definitions and fences separate with CRLF", () => {
    const text = ["# 시작", "~~~", "# 숨김", "[코드]: #tag", "~~~", "[참조]: #hidden", "# 끝"].join("\r\n");
    const result = parse(text);
    expect(result.headings.map((heading) => heading.text)).toEqual(["시작", "끝"]);
    expect(result.inlineTags).toEqual([]);
    const { start, end } = result.headings[1]!.span!;
    expect(Buffer.from(text).subarray(start, end).toString()).toBe("# 끝");
  });

  it.each([
    ["---\n---\n# 본문", "", 4, 4],
    ["---\r\n---  \r\n# 본문", "", 5, 5],
    ["---\ntitle: 한글\n---  \n# 본문", "title: 한글\n", 4, 18],
    ["---\r\ntitle: 한글\r\n---\r\n# 본문", "title: 한글\r\n", 5, 20],
    ["---\ntitle: 🌿\n---", "title: 🌿\n", 4, 16],
  ] as const)("reads the exact UTF-8 range of %j", (text, raw, start, end) => {
    const { frontmatter, headings } = parse(text);
    expect(frontmatter).toMatchObject({ exists: true, rawText: raw, rawSpan: { start, end } });
    expect(frontmatter.invalid).not.toBe(true);
    expect(Buffer.from(text).subarray(start, end).toString()).toBe(raw);
    expect(headings.map((h) => h.text)).toEqual(text.includes("본문") ? ["본문"] : []);
  });

  it("preserves invalid YAML bounds and never treats an unclosed header as body", () => {
    const malformed = parse("---\ntags: [\n---\n# 본문");
    expect(malformed.frontmatter).toMatchObject({ invalid: true, rawSpan: { start: 4, end: 12 } });
    expect(malformed.headings[0]?.text).toBe("본문");
    const unclosed = parse("---\ntitle: 잘못된 문서\n# 내부");
    expect(unclosed.frontmatter).toEqual({ exists: true, invalid: true });
    expect(unclosed.headings).toEqual([]);
  });

  it("uses the normalized basename for a note without a header or heading", () => {
    const plain = parse("내용만 있습니다.");
    expect(plain.frontmatter.exists).toBe(false);
    expect(plain.title).toBe("문서");
  });
});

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

describe("한 줄에서 코드와 일반 태그 구분", () => {
  function parse(text: string) {
    const contentBytes = Buffer.from(text);
    return parseNote({ config: CONFIG, meta: metaFor("한글.md", contentBytes), contentBytes, text });
  }

  it.each(["https://example.com", "<!-- 참고 -->", "%%주석%%", "<code>설명</code>"])(
    "%s 뒤의 코드 예제를 태그나 링크 수정 대상으로 보지 않는다",
    (prefix) => {
      const text = prefix + " 📝 `#CODE_HERE [[예시]]` #REAL_TAG\r\n";
      const parsed = parse(text);
      expect(parsed.links).toEqual([]);
      expect(parsed.inlineTags.map((t) => t.raw)).toEqual(["REAL_TAG"]);
      const { start, end } = parsed.inlineTags[0]!.span;
      expect(Buffer.from(text).subarray(start, end).toString()).toBe("#REAL_TAG");
    },
  );

  it("더 긴 백틱 묶음은 짧은 코드 구간의 닫는 표시가 아니다", () => {
    const parsed = parse("문장 `앞 `` #CODE_ONLY 뒤` #REAL_TAG");
    expect(parsed.inlineTags.map((t) => t.raw)).toEqual(["REAL_TAG"]);
  });

  it("댓글 안의 백틱이 다른 코드 구간의 시작이나 끝을 가리지 않는다", () => {
    const parsed = parse("<!-- ` --> #BEFORE `#CODE_ONLY` #AFTER");
    expect(parsed.inlineTags.map((t) => t.raw)).toEqual(["BEFORE", "AFTER"]);
  });
});

describe("문자 인덱스와 UTF-8 바이트 위치", () => {
  it.each(["\n", "\r\n"])("이모지 뒤에 있는 링크와 태그를 원문 그대로 찾는다 (%j)", (eol) => {
    const text = [
      "---", "title: 한글 🗂️", "---", "# 머리 🌊",
      "🇰🇷 [[기록#문단|공부]] 🌸 [참고](메모(1).md) ![[Assets/꽃.png]]",
      "<https://example.org/a> [자료][ref] #REAL_TAG 🏕️ #새기록",
      "[ref]: 자료.md", "`#가짜`",
    ].join(eol);
    const contentBytes = Buffer.from(text, "utf8");
    const parsed = parseNote({ config: CONFIG, meta: metaFor("예시.md", contentBytes), contentBytes, text });
    const slice = ({start,end}:{start:number;end:number}) => contentBytes.subarray(start,end).toString();
    expect(parsed.title).toBe("한글 🗂️");
    expect(parsed.links.map(l=>slice(l.span))).toEqual([
      "[[기록#문단|공부]]", "[참고](메모(1).md)", "![[Assets/꽃.png]]", "<https://example.org/a>", "[자료][ref]",
    ]);
    expect(parsed.inlineTags.map(t=>slice(t.span))).toEqual(["#REAL_TAG","#새기록"]);
    expect(parsed.attachments.map(a=>slice(a.span))).toEqual(["![[Assets/꽃.png]]"]);
    expect(parsed.headings.map(h=>slice(h.span))).toEqual(["# 머리 🌊"]);
  });
});
