import path from "node:path";

import { yamlMap } from "./yaml.js";

import type {
  AttachmentRef,
  FrontmatterInfo,
  Heading,
  Link,
  NotesConfig,
  ParsedNote,
  Span,
  TagOccur,
} from "../shared/types.js";
import { buildUtf8ByteOffsets, byteSpanFromStringSpan } from "./utf8.js";
import { slugifyObsidianHeading } from "./resolver.js";
import { normalizeTag } from "./tags.js";

type StringSpan = { start: number; end: number }; // UTF-16 indices

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizePosixPath(p: string): string {
  return p.replaceAll("\\", "/");
}

function mergeSpans(spans: StringSpan[]): StringSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: StringSpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (!last || s.start > last.end) out.push({ ...s });
    else last.end = Math.max(last.end, s.end);
  }
  return out;
}

function isInsideMergedSpans(merged: StringSpan[], pos: number): boolean {
  let lo = 0;
  let hi = merged.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = merged[mid]!;
    if (pos < s.start) hi = mid - 1;
    else if (pos >= s.end) lo = mid + 1;
    else return true;
  }
  return false;
}

function toByteSpan(byteOffsets: Uint32Array, span: StringSpan): Span {
  return byteSpanFromStringSpan(byteOffsets, span);
}

function findLineEnd(text: string, start: number): number {
  const idx = text.indexOf("\n", start);
  return idx === -1 ? text.length : idx + 1;
}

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

  const protectedSpans: StringSpan[] = [];
  if (frontmatter.exists) {
    protectedSpans.push({ start: 0, end: bodyStartIndex });
  }

  const fences = findFencedCodeBlocks(text, bodyStartIndex);
  protectedSpans.push(...fences);

  const refDefLines = findReferenceDefinitionLines(text, bodyStartIndex, fences);
  // Exclude indented code and raw blocks commonly pasted into Markdown.
  for (const m of text.matchAll(
    /^(?: {4}|\t)[^\r\n]+|<(pre|code|script|style|textarea)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gim,
  )) {
    if (m.index >= bodyStartIndex && !isInsideMergedSpans(fences, m.index))
      refDefLines.push({ start: m.index, end: m.index + m[0].length });
  }
  for (const match of text.matchAll(/<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|https?:\/\/[^\s<>]+/gi)) {
    if (
      match.index >= bodyStartIndex &&
      !isInsideMergedSpans(fences, match.index) &&
      text[match.index - 1] !== "<" &&
      text[match.index - 1] !== "("
    )
      refDefLines.push({ start: match.index, end: match.index + match[0].length });
  }
  protectedSpans.push(...refDefLines);

  const inlineCode = findInlineCodeSpans(text, bodyStartIndex, fences, refDefLines);
  protectedSpans.push(...inlineCode);

  const mergedBaseProtected = mergeSpans(protectedSpans);

  const headings = extractHeadings(text, bodyStartIndex, mergedBaseProtected, byteOffsets);

  const links = extractLinks(text, bodyStartIndex, mergedBaseProtected, byteOffsets);
  const linkSpans = links.map((l) => toStringSpanFromByteSpan(byteOffsets, l.span));
  const mergedProtected = mergeSpans([...mergedBaseProtected, ...linkSpans]);

  const inlineTags = extractInlineTags(text, bodyStartIndex, mergedProtected, byteOffsets, config);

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

function computeTitle(notePath: string, frontmatterData: unknown, headings: Heading[]): string {
  if (
    isRecord(frontmatterData) &&
    typeof frontmatterData.title === "string" &&
    frontmatterData.title.trim().length > 0
  ) {
    return frontmatterData.title.trim();
  }
  const h1 = headings.find((h) => h.level === 1);
  if (h1) return h1.text;
  return path.posix.basename(normalizePosixPath(notePath), path.posix.extname(normalizePosixPath(notePath)));
}

function stringIndexFromByteOffset(byteOffsets: Uint32Array, byteOffset: number): number {
  let lo = 0;
  let hi = byteOffsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (byteOffsets[mid]! < byteOffset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function toStringSpanFromByteSpan(byteOffsets: Uint32Array, span: Span): StringSpan {
  const start = stringIndexFromByteOffset(byteOffsets, span.start);
  const end = stringIndexFromByteOffset(byteOffsets, span.end);
  return { start, end };
}

function parseFrontmatter(
  contentBytes: Buffer,
  text: string,
  byteOffsets: Uint32Array,
): { frontmatter: FrontmatterInfo; bodyStartIndex: number } {
  const startsWithLf =
    contentBytes.length >= 4 && contentBytes.subarray(0, 4).equals(Buffer.from("---\n", "utf8"));
  const startsWithCrlf =
    contentBytes.length >= 5 && contentBytes.subarray(0, 5).equals(Buffer.from("---\r\n", "utf8"));
  if (!startsWithLf && !startsWithCrlf) {
    return { frontmatter: { exists: false }, bodyStartIndex: 0 };
  }

  const openingLineEnd = text.indexOf("\n");
  if (openingLineEnd === -1) return { frontmatter: { exists: false }, bodyStartIndex: 0 };
  const yamlStartIndex = openingLineEnd + 1;

  let searchIndex = yamlStartIndex;
  while (searchIndex < text.length) {
    const lineEnd = findLineEnd(text, searchIndex);
    const line = text.slice(searchIndex, lineEnd).replace(/\r?\n$/, "");
    if (/^---\s*$/.test(line)) {
      const yamlEndIndex = searchIndex;
      const bodyStartIndex = lineEnd;
      const rawText = text.slice(yamlStartIndex, yamlEndIndex);
      const rawSpan = toByteSpan(byteOffsets, { start: yamlStartIndex, end: yamlEndIndex });

      let data: unknown = undefined;
      try {
        data = yamlMap(rawText).toJS({ maxAliasCount: 0 });
      } catch {
        return { frontmatter: { exists: true, invalid: true, rawSpan, rawText }, bodyStartIndex };
      }

      return { frontmatter: { exists: true, rawSpan, rawText, data }, bodyStartIndex };
    }
    searchIndex = lineEnd;
  }

  return { frontmatter: { exists: true, invalid: true }, bodyStartIndex: text.length };
}

function findFencedCodeBlocks(text: string, bodyStartIndex: number): StringSpan[] {
  const spans: StringSpan[] = [];
  let inFence: { markerChar: "`" | "~"; markerLen: number; startIndex: number } | null = null;

  let lineStart = bodyStartIndex;
  while (lineStart < text.length) {
    const lineEnd = findLineEnd(text, lineStart);
    const line = text.slice(lineStart, lineEnd).replace(/\r?\n$/, "");
    const trimmed = line.trimStart().replace(/^(?:>\s*)+/, "");
    const markerMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (markerMatch) {
      const marker = markerMatch[1]!;
      const markerChar = marker[0] as "`" | "~";
      const markerLen = marker.length;
      if (!inFence) {
        inFence = { markerChar, markerLen, startIndex: lineStart };
      } else if (
        inFence.markerChar === markerChar &&
        markerLen >= inFence.markerLen &&
        !markerMatch[2]!.trim()
      ) {
        spans.push({ start: inFence.startIndex, end: lineEnd });
        inFence = null;
      }
      lineStart = lineEnd;
      continue;
    }

    lineStart = lineEnd;
  }

  if (inFence) spans.push({ start: inFence.startIndex, end: text.length });
  return spans;
}

function findReferenceDefinitionLines(
  text: string,
  bodyStartIndex: number,
  fences: StringSpan[],
): StringSpan[] {
  const spans: StringSpan[] = [];
  const fenceSpans = mergeSpans(fences);
  let lineStart = bodyStartIndex;
  while (lineStart < text.length) {
    if (isInsideMergedSpans(fenceSpans, lineStart)) {
      lineStart = findLineEnd(text, lineStart);
      continue;
    }
    const lineEnd = findLineEnd(text, lineStart);
    const line = text.slice(lineStart, lineEnd).replace(/\r?\n$/, "");
    if (/^\s*\[[^\]]+\]:\s+\S+/.test(line)) spans.push({ start: lineStart, end: lineEnd });
    lineStart = lineEnd;
  }
  return spans;
}

function findInlineCodeSpans(
  text: string,
  bodyStartIndex: number,
  fences: StringSpan[],
  refDefLines: StringSpan[],
): StringSpan[] {
  const base = mergeSpans([...fences, ...refDefLines]);
  const spans: StringSpan[] = [];

  let lineStart = bodyStartIndex;
  while (lineStart < text.length) {
    const lineEnd = findLineEnd(text, lineStart);
    const line = text.slice(lineStart, lineEnd);

    let i = 0;
    while (i < line.length) {
      const tickStart = line.indexOf("`", i);
      if (tickStart === -1) break;
      let tickLen = 1;
      while (tickStart + tickLen < line.length && line[tickStart + tickLen] === "`") tickLen++;
      // A URL or comment may cover only the beginning of this line.
      // Ignore delimiters inside it, but scan the text that follows.
      i = tickStart + tickLen;
      if (isInsideMergedSpans(base, lineStart + tickStart)) continue;
      const delimiter = "`".repeat(tickLen);
      let close = line.indexOf(delimiter, i);
      while (close !== -1 && line[close + tickLen] === "`") {
        // A longer backtick run is literal content, not a closing delimiter.
        let after = close + tickLen;
        while (line[after] === "`") after++;
        close = line.indexOf(delimiter, after);
      }
      if (close === -1) continue;
      spans.push({ start: lineStart + tickStart, end: lineStart + close + tickLen });
      i = close + tickLen;
    }

    lineStart = lineEnd;
  }

  return spans;
}

function extractHeadings(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
  byteOffsets: Uint32Array,
): Heading[] {
  const headings: Heading[] = [];
  const seen = new Map<string, number>();

  let lineStart = bodyStartIndex;
  while (lineStart < text.length) {
    if (isInsideMergedSpans(protectedSpans, lineStart)) {
      lineStart = findLineEnd(text, lineStart);
      continue;
    }
    const lineEnd = findLineEnd(text, lineStart);
    const line = text.slice(lineStart, lineEnd).replace(/\r?\n$/, "");

    const m = /^(#{1,6})\s+(.+)$/.exec(line);
    if (m) {
      const level = m[1]!.length;
      const headingText = m[2]!.trim();
      const base = slugifyObsidianHeading(headingText);
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      const anchor = count === 0 ? base : `${base}-${count}`;
      headings.push({
        level,
        text: headingText,
        anchor,
        span: toByteSpan(byteOffsets, { start: lineStart, end: lineStart + line.length }),
      });
    }

    lineStart = lineEnd;
  }

  return headings;
}

function extractLinks(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
  byteOffsets: Uint32Array,
): Link[] {
  const links: Link[] = [];
  const merged = protectedSpans;

  // wiki links
  let idx = bodyStartIndex;
  while (idx < text.length) {
    const start = text.indexOf("[[", idx);
    if (start === -1) break;
    if (isInsideMergedSpans(merged, start)) {
      idx = start + 2;
      continue;
    }
    const end = text.indexOf("]]", start + 2);
    if (end === -1) break;
    if (text[start - 1] === "\\" || text.slice(start, end).includes("\n") || isInsideMergedSpans(merged, end)) {
      idx = start + 2;
      continue;
    }
    const isEmbed = start > 0 && text[start - 1] === "!" && !isInsideMergedSpans(merged, start - 1);
    const rawStart = isEmbed ? start - 1 : start;
    const rawEnd = end + 2;
    const raw = text.slice(rawStart, rawEnd);
    const inner = text.slice(start + 2, end);
    const { targetRaw, anchorRaw, aliasText } = parseWikiInner(inner);
    links.push({
      type: "wiki",
      raw,
      targetRaw,
      anchorRaw,
      aliasText,
      embed: isEmbed,
      span: toByteSpan(byteOffsets, { start: rawStart, end: rawEnd }),
    });
    idx = rawEnd;
  }

  // autolinks
  const autoRe = /<https?:\/\/[^>\s]+>/g;
  for (const m of text.slice(bodyStartIndex).matchAll(autoRe)) {
    const start = bodyStartIndex + (m.index ?? 0);
    const end = start + m[0]!.length;
    if (isInsideMergedSpans(merged, start)) continue;
    const url = m[0]!.slice(1, -1);
    links.push({
      type: "autolink",
      raw: m[0]!,
      targetRaw: url,
      span: toByteSpan(byteOffsets, { start, end }),
      resolved: { status: "external", url },
    });
  }

  // markdown links / images and ref-style
  links.push(...extractMarkdownAndRefLinks(text, bodyStartIndex, merged, byteOffsets));

  return links.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
}

function parseWikiInner(inner: string): {
  targetRaw: string;
  anchorRaw: string | null;
  aliasText: string | null;
} {
  const pipe = inner.indexOf("|");

  const aliasText = pipe !== -1 ? inner.slice(pipe + 1) : null;
  const beforeAlias = pipe !== -1 ? inner.slice(0, pipe) : inner;
  const hash = beforeAlias.indexOf("#");
  const anchorRaw = hash !== -1 ? beforeAlias.slice(hash + 1) : null;
  const targetRaw = hash !== -1 ? beforeAlias.slice(0, hash) : beforeAlias;
  return { targetRaw, anchorRaw, aliasText };
}

function extractMarkdownAndRefLinks(
  text: string,
  bodyStartIndex: number,
  protectedSpans: StringSpan[],
  byteOffsets: Uint32Array,
): Link[] {
  const out: Link[] = [];

  let idx = bodyStartIndex;
  while (idx < text.length) {
    const openBracket = text.indexOf("[", idx);
    if (openBracket === -1) break;
    if (isInsideMergedSpans(protectedSpans, openBracket)) {
      idx = openBracket + 1;
      continue;
    }

    const isImage =
      openBracket > 0 && text[openBracket - 1] === "!" && !isInsideMergedSpans(protectedSpans, openBracket - 1);
    const start = isImage ? openBracket - 1 : openBracket;

    const closeBracket = text.indexOf("]", openBracket + 1);
    if (closeBracket === -1) break;

    if (text[openBracket + 1] === "[" || text[closeBracket + 1] === "]") {
      idx = closeBracket + 1;
      continue;
    }
    if (text[openBracket - 1] === "\\") {
      idx = closeBracket + 1;
      continue;
    }
    const nested = text.lastIndexOf("[", closeBracket);
    if (nested > openBracket) {
      idx = nested;
      continue;
    }
    const next = text[closeBracket + 1] ?? "";
    if (next === "(") {
      let closeParen = -1,
        level = 1;
      for (let k = closeBracket + 2; k < text.length && text[k] !== "\n"; k++) {
        if (text[k] === "\\") {
          k++;
          continue;
        }
        if (text[k] === "(") level++;
        if (text[k] === ")" && --level === 0) {
          closeParen = k;
          break;
        }
      }
      if (closeParen === -1) {
        idx = closeBracket + 1;
        continue;
      }
      const rawEnd = closeParen + 1;
      const raw = text.slice(start, rawEnd);
      const targetRaw = text.slice(closeBracket + 2, closeParen);
      const type = isImage ? "image" : "md";
      out.push({
        type,
        raw,
        targetRaw,
        span: toByteSpan(byteOffsets, { start, end: rawEnd }),
        resolved: isExternalUrl(targetRaw.trim())
          ? { status: "external", url: targetRaw.trim() }
          : { status: "ignored" },
      });
      idx = rawEnd;
      continue;
    }

    if (next === "[") {
      const closeRef = text.indexOf("]", closeBracket + 2);
      if (closeRef === -1) {
        idx = closeBracket + 1;
        continue;
      }
      const rawEnd = closeRef + 1;
      const raw = text.slice(start, rawEnd);
      const refId = text.slice(closeBracket + 2, closeRef);
      out.push({
        type: "ref",
        raw,
        targetRaw: refId,
        span: toByteSpan(byteOffsets, { start, end: rawEnd }),
        resolved: { status: "ignored" },
      });
      idx = rawEnd;
      continue;
    }

    idx = closeBracket + 1;
  }

  return out;
}

function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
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
      span: toByteSpan(byteOffsets, { start, end }),
    });
  }
  return out;
}

function extractAttachments(links: Link[], config: NotesConfig): AttachmentRef[] {
  const assetsDir = config.assets.assets_dir.replaceAll("\\", "/").replaceAll(/\/+$/g, "");
  const out: AttachmentRef[] = [];
  for (const link of links) {
    if (link.resolved?.status === "external") continue;
    if (link.type === "image") {
      const p = normalizePosixPath(
        link.targetRaw
          .trim()
          .replace(/^<([^>]+)>.*$/, "$1")
          .replace(/\s+["'][^"']*["']$/, "")
          .split(/[?#]/)[0]!,
      );
      if (/^[a-z][\w+.-]*:|^\/\//i.test(p)) continue;
      if (p.length === 0) continue;
      out.push({ path: p, exists: false, kind: "image", span: link.span });
      continue;
    }
    if (link.type === "wiki" && link.embed) {
      const target = normalizePosixPath(link.targetRaw.trim());
      if (!target) continue;
      const isAsset = target.startsWith(`${assetsDir}/`) || /\.(png|jpg|jpeg|gif|webp|svg|pdf)$/i.test(target);
      if (!isAsset) continue;
      out.push({ path: target, exists: false, kind: "image", span: link.span });
    }
  }
  return out;
}
