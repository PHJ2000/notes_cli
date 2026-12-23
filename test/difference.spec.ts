import { expect, it } from "vitest";
import * as util from "node:util";
import { difference } from "../src/report/difference.js";

const compare = (a: string, b: string) => difference(Buffer.from(a), Buffer.from(b));
const lines = it.runIf(typeof util.diff === "function");

it("BOM만 달라졌으면 일치하는 본문을 담지 않는다", () => {
  expect(compare("\ufeff기록", "기록")).toMatchObject({ rows: [], bom: "UTF-8 BOM 제거" });
  expect(compare("", "\ufeff")).toMatchObject({ rows: [], bom: "UTF-8 BOM 추가" });
  expect(compare("", "")).toMatchObject({ rows: [], added: 0, removed: 0 });
});

lines("다른 줄만 양쪽의 실제 줄 번호와 줄바꿈으로 구분한다", () => {
  const change = compare("머리\r\n하나\r\n중간\n끝", "머리\r\n중간\n끝\n새 글");
  expect(change.rows.filter((row) => row.side === "original")).toEqual([
    { side: "original", line: 2, text: "하나", eol: "CRLF" },
    { side: "original", line: 4, text: "끝", eol: "끝" },
  ]);
  expect(change.rows.filter((row) => row.side === "live")).toEqual([
    { side: "live", line: 3, text: "끝", eol: "LF" },
    { side: "live", line: 4, text: "새 글", eol: "끝" },
  ]);
  expect(compare("", "\n").rows).toEqual([{ side: "live", line: 1, text: "", eol: "LF" }]);
});

lines("반복된 줄, 삽입과 삭제가 섞여도 표시하지 않은 나머지 기록이 일치한다", () => {
  const choices = [
    "",
    ...Array.from({ length: 32 }, (_, i) =>
      i
        .toString(2)
        .padStart(5, "0")
        .split("")
        .map((x) => x + "\n")
        .join(""),
    ),
  ];
  for (const a of choices)
    for (const b of choices) {
      const delta = compare(a, b);
      const rest = [a, b].map((source, i) => {
        const tokens = source.split("\n");
        for (const row of delta.rows.filter((r) => r.side === (i ? "live" : "original"))) {
          expect(tokens[row.line - 1]).toBe(row.text);
          delete tokens[row.line - 1];
        }
        return tokens.filter((x) => x !== undefined);
      });
      expect(rest[0]).toEqual(rest[1]);
    }
});

it("깨진 인코딩, 바이너리와 큰 비교는 노트 내용을 노출하지 않는다", () => {
  const bad = [
    undefined,
    Buffer.from([255]),
    Buffer.from("하나\0"),
    Buffer.alloc(256 * 1024, 97),
    Buffer.from("줄\n".repeat(1201)),
  ];
  for (const input of bad)
    expect(difference(input, Buffer.from("제외"))).toMatchObject({
      rows: [],
      unavailable: expect.any(String),
    });
});

lines("긴 글은 생략 사실을 알리고 양쪽을 각각 제한한다", () => {
  const delta = compare("원본\n".repeat(70), "🎵".repeat(255) + "\n" + "추가\n".repeat(99));
  expect(delta).toMatchObject({ removed: 70, added: 100, clipped: true });
  expect(delta.rows).toHaveLength(120);
  expect(delta.rows.find((r) => r.side === "live")?.text).toBe("🎵".repeat(240) + "…");
  expect(compare("a\n".repeat(8000), "a\n".repeat(8000) + "새 글").rows[0].line).toBe(8001);
});
