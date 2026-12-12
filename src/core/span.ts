import type { Eol, Patch, Span } from "../shared/types.js";
import { eolToString } from "./fsutil.js";

export type FrontmatterBounds = {
  firstDelimiterEnd: number; // after first "---" line incl. EOL
  closingDelimiterStart: number; // at start of closing "---" line
  closingDelimiterEnd: number; // after closing "---" line incl. EOL if present
};

export function findFrontmatterBounds(contentBytes: Buffer, eol: Eol): FrontmatterBounds | null {
  const eolStr = eolToString(eol);
  const eolBytes = Buffer.from(eolStr, "utf8");
  const first = Buffer.concat([Buffer.from("---", "utf8"), eolBytes]);
  if (contentBytes.indexOf(first) !== 0) return null;

  const firstDelimiterEnd = first.length;
  const pattern = Buffer.concat([eolBytes, Buffer.from("---", "utf8"), eolBytes]);
  const idx = contentBytes.indexOf(pattern, firstDelimiterEnd);
  if (idx !== -1) {
    const closingDelimiterStart = idx + eolBytes.length;
    const closingDelimiterEnd = closingDelimiterStart + 3 + eolBytes.length;
    return { firstDelimiterEnd, closingDelimiterStart, closingDelimiterEnd };
  }

  const pattern2 = Buffer.concat([eolBytes, Buffer.from("---", "utf8")]);
  const idx2 = contentBytes.indexOf(pattern2, firstDelimiterEnd);
  if (idx2 !== -1 && idx2 + eolBytes.length + 3 === contentBytes.length) {
    const closingDelimiterStart = idx2 + eolBytes.length;
    const closingDelimiterEnd = closingDelimiterStart + 3;
    return { firstDelimiterEnd, closingDelimiterStart, closingDelimiterEnd };
  }

  return null;
}

export function validateSpan(span: Span, contentLength: number): void {
  if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end))
    throw Error("정수 바이트 위치가 필요합니다.");
  if (span.start < 0 || span.end < 0)
    throw new Error(`Invalid span: negative offset (${span.start}, ${span.end})`);
  if (span.start > span.end) throw new Error(`Invalid span: start > end (${span.start}, ${span.end})`);
  if (span.end > contentLength)
    throw new Error(`Invalid span: end out of range (${span.end} > ${contentLength})`);
}

export function validatePatches(patches: Patch[], contentLength: number): void {
  const sorted = [...patches].sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  let lastEnd = 0;
  for (const patch of sorted) {
    validateSpan(patch.span, contentLength);
    if (patch.span.start < lastEnd) throw new Error("Overlapping patches are not supported");
    lastEnd = patch.span.end;
  }
}

export function applyPatchesToBytes(contentBytes: Buffer, patches: Patch[]): Buffer {
  validatePatches(patches, contentBytes.length);
  const sorted = [...patches].sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  const output: Buffer[] = [];
  let cursor = 0;
  for (const patch of sorted) {
    const { start, end } = patch.span;
    for (const pos of [start, end])
      if (pos < contentBytes.length && (contentBytes[pos]! & 0xc0) === 0x80)
        throw Error("UTF-8 문자 중간을 수정할 수 없습니다.");
    if (
      typeof patch.replacement !== "string" ||
      Buffer.from(patch.replacement).toString() !== patch.replacement ||
      patch.replacement.includes("\0")
    )
      throw Error("올바른 대체 문자열이 필요합니다.");
    output.push(contentBytes.subarray(cursor, start), Buffer.from(patch.replacement));
    cursor = end;
  }
  output.push(contentBytes.subarray(cursor));
  return Buffer.concat(output);
}
