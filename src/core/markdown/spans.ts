export type StringSpan = { start: number; end: number }; // UTF-16 indices

export function mergeSpans(spans: StringSpan[]): StringSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: StringSpan[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (!last || s.start > last.end) out.push({ ...s });
    else last.end = Math.max(last.end, s.end);
  }
  return out;
}

export function isInsideMergedSpans(merged: StringSpan[], pos: number): boolean {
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

export function findLineEnd(text: string, start: number): number {
  const idx = text.indexOf("\n", start);
  return idx === -1 ? text.length : idx + 1;
}

// The end offset includes the original line ending. The text used for matching does not.
export function* unprotectedLines(text: string, start: number, merged: StringSpan[]) {
  while (start < text.length) {
    const end = findLineEnd(text, start);
    if (!isInsideMergedSpans(merged, start)) {
      yield { start, end, line: text.slice(start, end).replace(/\r?\n$/, "") };
    }
    start = end;
  }
}
