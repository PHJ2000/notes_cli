import path from "node:path";
import type { FrontmatterInfo, Heading } from "../../shared/types.js";
import { yamlMap } from "../yaml.js";
import { slugifyObsidianHeading } from "../resolver.js";
import { byteSpanFromStringSpan } from "../utf8.js";
import { findLineEnd, isInsideMergedSpans, normalizePosixPath, type StringSpan } from "./spans.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function computeTitle(notePath: string, frontmatterData: unknown, headings: Heading[]): string {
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

export function parseFrontmatter(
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
      const rawSpan = byteSpanFromStringSpan(byteOffsets, { start: yamlStartIndex, end: yamlEndIndex });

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

export function extractHeadings(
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
        span: byteSpanFromStringSpan(byteOffsets, { start: lineStart, end: lineStart + line.length }),
      });
    }

    lineStart = lineEnd;
  }

  return headings;
}
