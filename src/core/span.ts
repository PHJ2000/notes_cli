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
  const sorted = [...patches].sort((a, b) => b.span.start - a.span.start || b.span.end - a.span.end);

  let out = contentBytes;
  for (const patch of sorted) {
    const before = out.subarray(0, patch.span.start);
    const after = out.subarray(patch.span.end);
    const replacement = Buffer.from(patch.replacement, "utf8");
    out = Buffer.concat([before, replacement, after]);
  }
  return out;
}
