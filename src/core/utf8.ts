export function buildUtf8ByteOffsets(text: string): Uint32Array {
  const offsets = new Uint32Array(text.length + 1);
  let byteOffset = 0;
  offsets[0] = 0;
  for (let i = 0; i < text.length; i++) {
    const codeUnit = text.charCodeAt(i);
    let bytes = 0;

    if (codeUnit < 0x80) {
      bytes = 1;
    } else if (codeUnit < 0x800) {
      bytes = 2;
    } else if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      bytes = 3; // lone high surrogate encodes as U+FFFD in Node's UTF-8
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      const prev = i > 0 ? text.charCodeAt(i - 1) : 0;
      bytes = prev >= 0xd800 && prev <= 0xdbff ? 1 : 3; // completes surrogate pair: 4 - 3 = 1
    } else {
      bytes = 3;
    }

    byteOffset += bytes;
    offsets[i + 1] = byteOffset;
  }
  return offsets;
}

export function byteSpanFromStringSpan(
  byteOffsets: Uint32Array,
  span: { start: number; end: number },
): { start: number; end: number } {
  return { start: byteOffsets[span.start] ?? 0, end: byteOffsets[span.end] ?? 0 };
}
