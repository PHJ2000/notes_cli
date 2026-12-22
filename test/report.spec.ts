import { describe, expect, it } from "vitest";
import { createReportIndex, reportCsv, type View } from "../src/report/model.js";
import type { Snapshot } from "../src/report/data.js";

const snapshot: Snapshot = {
  name: "예제",
  planId: "p",
  edits: 1,
  edges: 1,
  notes: [
    { path: "솔로.md", title: "=총계", tags: ["한글"], to: [], from: [] },
    { path: "작업/자료.md", title: "새 글", tags: ["연습", "한글"], to: ["끝.md"], from: [] },
  ],
  items: [
    {
      path: "작업/자료.md",
      rule: "TAG-010",
      level: "warn",
      label: "표기",
      info: "수정 확인",
      line: 3,
      repair: true,
      before: "ABC",
      after: "abc",
      candidates: [],
    },
  ],
};
describe("오프라인 보고서", () => {
  const index = createReportIndex(snapshot);
  const chosen = new Set(["작업/자료.md"]);
  const filter = (view: View, type = "all", query = "", key = "all", focusPath = "") =>
    index.filtered({ view, type, query, key, chosen, focusPath });
  it("한글 자모와 영문 대소문자를 정규화하고 파일·규칙 필터를 교차한다", () => {
    const q = "한글".normalize("NFD") + " aBc";
    expect(filter("issues", "chosen", q, "TAG")).toEqual(snapshot.items);
    expect(filter("issues", "chosen", q, "LNK")).toEqual([]);
    expect(filter("issues", "chosen", q, "TAG", "솔로.md")).toEqual([]);
    expect(filter("notes", "solo")).toEqual([snapshot.notes[0]]);
    expect(filter("notes", "some")).toEqual([snapshot.notes[1]]);
    expect(filter("tags", "many")).toEqual([{ tag: "한글", paths: ["솔로.md", "작업/자료.md"] }]);
    expect(filter("notes", "repair", "", "f" + index.folders.indexOf("작업"))).toEqual([snapshot.notes[1]]);
  });
  it("검색을 반복해도 선택 변경, CSV의 열과 수식 처리를 반영한다", () => {
    const selected = new Set<string>();
    const get = () =>
      index.filtered({
        view: "issues",
        type: "chosen",
        query: "ABC",
        focusPath: "",
        key: "all",
        chosen: selected,
      });
    expect(get()).toEqual([]);
    selected.add("작업/자료.md");
    expect(reportCsv("issues", get(), selected)).toContain('"수정 후보","선택"');
    selected.clear();
    expect(get()).toEqual([]);
    const text = reportCsv("notes", filter("notes", "solo"), selected);
    expect(text.startsWith("\ufeff")).toBe(true);
    expect(text).toContain('"솔로.md","\'=총계"');
    expect(text).not.toContain("자료.md");
    expect(text.endsWith("\r\n")).toBe(true);
  });
});
