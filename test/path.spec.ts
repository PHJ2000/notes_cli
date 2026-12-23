import { describe, it, expect } from "vitest";
import { pathsFrom, connections, type Neighbours } from "../src/core/connections.js";
import type { GraphIndex } from "../src/shared/types.js";
import { createTrail } from "../src/report/trail.js";

function graph(size: number, edges: number[][]) {
  const nodes = Array.from({ length: size }, (_, i) => ({ path: String(i) }));
  return connections({
    nodes,
    edges: edges.map(([from, to]) => ({ from: String(from), to: String(to) })),
  } as GraphIndex);
}

describe("연결 경로", () => {
  it("순환, 자기 자신, 중복 연결을 한 번만 처리하고 노트마다 짧은 경로를 찾는다", () => {
    const notes = graph(6, [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 3],
      [1, 3],
      [3, 4],
      [2, 4],
      [4, 0],
    ]);
    const from = pathsFrom(notes, "0", false);
    expect(from("0")).toEqual(["0"]);
    expect(from("3")).toEqual(["0", "1", "3"]);
    expect(from("4")).toEqual(["0", "2", "4"]);
    expect(from("5")).toEqual([]);
    expect(notes.get("1")!.to).toEqual(["3"]);
  });
  it("명시한 경우에만 들어오는 연결도 포함한다", () => {
    const notes = graph(4, [
      [0, 1],
      [2, 1],
      [2, 3],
    ]);
    expect(pathsFrom(notes, "0", false)("3")).toEqual([]);
    expect(pathsFrom(notes, "0", true)("3")).toEqual(["0", "1", "2", "3"]);
  });
  it("존재하지 않는 경로는 연결이 끊긴 노트와 구분한다", () => {
    const notes = graph(1, []);
    expect(() => pathsFrom(notes, "미정", true)).toThrow(/출발/);
    expect(() => pathsFrom(notes, "0", true)("../문서.md")).toThrow(/도착/);
  });
  it("자바스크립트 속성명이나 없는 목적지로 경로를 만들지 않는다", () => {
    const notes = new Map<string, Neighbours>([
      ["__proto__", { from: [], to: ["사라짐", "constructor"] }],
      ["constructor", { from: ["__proto__"], to: [] }],
    ]);
    expect(pathsFrom(notes, "__proto__", true)("constructor")).toEqual(["__proto__", "constructor"]);
  });
  it("2만 개 노트를 재귀 없이 탐색하고 한 페이지에 10개만 표시한다", () => {
    const size = 20000;
    const data = graph(
      size,
      Array.from({ length: size - 1 }, (_, i) => [i, i + 1]),
    );
    let searches = 0;
    const ui = createTrail(
      data,
      (...args) => {
        searches++;
        return pathsFrom(...args);
      },
      (_, value) => value,
      (s) => s,
    );
    ui.act("start", "0");
    expect(ui.render("19999").match(/<li>/g)).toHaveLength(10);
    ui.act("next", "19999");
    expect(ui.render("19999")).toContain('start="11"');
    expect(ui.render("10")).toContain('start="1"');
    expect(searches).toBe(1);
    ui.act("clear", "10");
    expect(ui.render("10")).not.toContain("가장 짧은 경로");
  });
});
