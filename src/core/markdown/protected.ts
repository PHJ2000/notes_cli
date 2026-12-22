import { findLineEnd, isInsideMergedSpans, mergeSpans, type StringSpan } from "./spans.js";

// String indices are UTF-16 until the parser publishes a source byte span.
export function protectedRanges(text: string, bodyStartIndex: number): StringSpan[] {
  const protectedSpans: StringSpan[] = [];
  if (bodyStartIndex > 0) {
    protectedSpans.push({ start: 0, end: bodyStartIndex });
  }

  const fences = findFencedCodeBlocks(text, bodyStartIndex);
  protectedSpans.push(...fences);

  const exclusions = findReferenceDefinitionLines(text, bodyStartIndex, fences);
  // Exclude indented code and raw blocks commonly pasted into Markdown.
  for (const m of text.matchAll(
    /^(?: {4}|\t)[^\r\n]+|<(pre|code|script|style|textarea)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gim,
  )) {
    if (m.index >= bodyStartIndex && !isInsideMergedSpans(fences, m.index))
      exclusions.push({ start: m.index, end: m.index + m[0].length });
  }
  for (const match of text.matchAll(/<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|https?:\/\/[^\s<>]+/gi)) {
    if (
      match.index >= bodyStartIndex &&
      !isInsideMergedSpans(fences, match.index) &&
      text[match.index - 1] !== "<" &&
      text[match.index - 1] !== "("
    )
      exclusions.push({ start: match.index, end: match.index + match[0].length });
  }
  protectedSpans.push(...exclusions);

  const inlineCode = findInlineCodeSpans(text, bodyStartIndex, fences, exclusions);
  protectedSpans.push(...inlineCode);

  return mergeSpans(protectedSpans);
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
  let lineStart = bodyStartIndex;
  while (lineStart < text.length) {
    if (isInsideMergedSpans(fences, lineStart)) {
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
  exclusions: StringSpan[],
): StringSpan[] {
  const base = mergeSpans([...fences, ...exclusions]);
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
