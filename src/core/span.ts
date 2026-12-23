import type { Patch, Span } from "../shared/types.js";
export function validateSpan(span: Span, contentLength: number): void {
  if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end))
    throw Error("정수 바이트 위치가 필요합니다.");
  if (span.start < 0 || span.end < 0)
    throw new Error(`Invalid span: negative offset (${span.start}, ${span.end})`);
  if (span.start > span.end) throw new Error(`Invalid span: start > end (${span.start}, ${span.end})`);
  if (span.end > contentLength)
    throw new Error(`Invalid span: end out of range (${span.end} > ${contentLength})`);
}

export function validatePatches(patches: Patch[], contentLength: number): Patch[] {
  const sorted = [...patches].sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  let lastEnd = 0;
  for (const patch of sorted) {
    validateSpan(patch.span, contentLength);
    if (patch.span.start < lastEnd) throw new Error("Overlapping patches are not supported");
    lastEnd = patch.span.end;
  }
  return sorted;
}

export function applyPatchesToBytes(contentBytes: Buffer, patches: Patch[]): Buffer {
  const sorted = validatePatches(patches, contentBytes.length);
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
