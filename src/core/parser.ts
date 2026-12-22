import type { NotesConfig, ParsedNote, TagOccur } from "../shared/types.js";
import { buildUtf8ByteOffsets, byteSpanFromStringSpan } from "./utf8.js";
import { normalizeTag } from "./tags.js";
import { computeTitle, extractHeadings, parseFrontmatter } from "./markdown/metadata.js";
import { extractAttachments, extractLinks } from "./markdown/links.js";
import { protectedRanges } from "./markdown/protected.js";
import { isInsideMergedSpans, mergeSpans, type StringSpan } from "./markdown/spans.js";

export type ParseInput = {
  config: NotesConfig;
  meta: ParsedNote["meta"];
  contentBytes: Buffer; // BOM-stripped bytes
  text: string;
};

export function parseNote(input: ParseInput): ParsedNote {
  const { config, meta, contentBytes, text } = input;
  const byteOffsets = buildUtf8ByteOffsets(text);

  const { frontmatter, bodyStartIndex } = parseFrontmatter(contentBytes, text, byteOffsets);

  const protectedText = protectedRanges(text, bodyStartIndex);
  const headings = extractHeadings(text, bodyStartIndex, protectedText, byteOffsets);
  const sourceLinks = extractLinks(text, bodyStartIndex, protectedText);
  const protectedTags = mergeSpans([...protectedText, ...sourceLinks.map((link) => link.span)]);
  const inlineTags = extractInlineTags(text, bodyStartIndex, protectedTags, byteOffsets, config);
  const links = sourceLinks.map((link) => ({
    ...link,
    span: byteSpanFromStringSpan(byteOffsets, link.span),
  }));
  const attachments = extractAttachments(links, config);

  const title = computeTitle(meta.path, frontmatter.data, headings);

  return {
    id: meta.path,
    meta,
    title,
    frontmatter,
    headings,
    inlineTags,
    links,
    attachments,
  };
}

function extractInlineTags(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
  byteOffsets: Uint32Array,
  config: NotesConfig,
): TagOccur[] {
  const out: TagOccur[] = [];
  const re = /#[\p{L}\p{N}_/-]+/gu;
  for (const m of text.slice(bodyStartIndex).matchAll(re)) {
    const start = bodyStartIndex + (m.index ?? 0);
    const end = start + m[0]!.length;
    if (isInsideMergedSpans(protectedSpans, start)) continue;

    const prev = start > 0 ? text[start - 1] : "";
    if (prev && /[\p{L}\p{N}]/u.test(prev)) continue;
    if (prev === "/" || prev === "#" || prev === "\\" || /^\d+$/.test(m[0].slice(1))) continue;

    const rawToken = m[0]!.slice(1);
    const { normalized, usedAlias } = normalizeTag(rawToken, config);
    out.push({
      raw: rawToken,
      normalized,
      usedAlias,
      span: byteSpanFromStringSpan(byteOffsets, { start, end }),
    });
  }
  return out;
}
