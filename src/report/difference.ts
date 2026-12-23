import * as util from "node:util";
import { isUtf8 } from "node:buffer";
import { stripUtf8Bom } from "../core/fsutil.js";

type Row = { side: "original" | "live"; line: number; text: string; eol: string };
export type Delta = {
  rows: Row[];
  unavailable?: string;
  bom?: string;
  removed: number;
  added: number;
  clipped: boolean;
};

function lines(bytes: Buffer) {
  const { bom, content } = stripUtf8Bom(bytes);
  const text = content.toString("utf8");
  return { bom: bom.length > 0, lines: (text.match(/[^\r\n]*(?:\r\n?|\n|$)/g) ?? []).filter(Boolean) };
}

// Keep line endings in the tokens so that CRLF, LF and an absent final
// newline can be reviewed without treating an unchanged body as a deletion.
export function difference(original?: Buffer, live?: Buffer): Delta {
  const result: Delta = { rows: [], removed: 0, added: 0, clipped: false };
  const skip = (unavailable: string) => ({ ...result, unavailable });
  if (!original || !live) return skip("양쪽을 모두 읽고 검증할 수 없어 본문은 생략했습니다.");
  if (original.equals(live)) return result;
  if (original.length + live.length > 256 * 1024) return skip("원본과 현재 파일의 합이 256 KiB를 넘습니다.");
  if (!isUtf8(original) || !isUtf8(live) || original.includes(0) || live.includes(0))
    return skip("UTF-8 텍스트만 비교할 수 있습니다.");
  const a = lines(original),
    b = lines(live);
  if (a.bom !== b.bom) result.bom = b.bom ? "UTF-8 BOM 추가" : "UTF-8 BOM 제거";
  let start = 0,
    endA = a.lines.length,
    endB = b.lines.length;
  while (start < Math.min(endA, endB) && a.lines[start] === b.lines[start]) start++;
  while (endA > start && endB > start && a.lines[endA - 1] === b.lines[endB - 1]) {
    endA--;
    endB--;
  }
  if (start === endA && start === endB) return result;
  if (endA + endB - 2 * start > 1200) return skip("같은 앞뒤 줄을 뺀 비교 범위가 1,200줄을 넘습니다.");
  if (typeof util.diff !== "function")
    return skip("줄 비교에는 Node.js 22.15 이상 또는 Linux 실행 파일이 필요합니다.");

  let oldLine = start,
    newLine = start;
  for (const [kind, token] of util.diff(a.lines.slice(start, endA), b.lines.slice(start, endB))) {
    if (kind >= 0) oldLine++;
    if (kind <= 0) newLine++;
    if (!kind) continue;
    if ((kind === 1 ? ++result.removed : ++result.added) > 60) {
      result.clipped = true;
      continue;
    }
    const eol = token.endsWith("\r\n")
      ? "CRLF"
      : token.endsWith("\n")
        ? "LF"
        : token.endsWith("\r")
          ? "CR"
          : "끝";
    const chars = Array.from(token.replace(/[\r\n]+$/, ""));
    if (chars.length > 240) result.clipped = true;
    result.rows.push({
      side: kind === 1 ? "original" : "live",
      line: kind === 1 ? oldLine : newLine,
      text: chars.length > 240 ? chars.slice(0, 240).join("") + "…" : chars.join(""),
      eol,
    });
  }
  return result;
}
