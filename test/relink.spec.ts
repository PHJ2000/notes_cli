import { it, expect, afterEach, beforeEach } from "vitest";
import { mkdtemp, readFile, writeFile, mkdir, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze } from "../src/core/analysis.js";
import { relink } from "../src/core/relink.js";
import { snapshot } from "../src/report/data.js";
import { history, locked, restore } from "../src/core/transaction.js";

let root: string;
const file = "일지/기록.md";
const original =
  "\ufeff# 기록\r\n\r\n🙂 [[공유#우리|가을]] · ![[공유|그대로]] · [[공유]] #Other_Tag\r\n`[[공유]]`";
const dest = "가/공유.md";
const alt = "나/공유.md";
const read = () => readFile(join(root, file), "utf8");
async function report() {
  const data = await snapshot(root, "연습", await analyze(root, root));
  return data.items.filter((i) => i.menu);
}
async function pick() {
  const menus = (await report()).map((item) => item.menu!);
  return {
    format: "maedeup-links/1",
    links: [
      { id: menus[0].id, file, target: dest },
      { id: menus[1].id, file, target: alt },
    ],
  };
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "maedeup-links-"));
  for (const d of ["가", "나", "일지"]) await mkdir(join(root, d));
  await writeFile(join(root, dest), "# 문서 1\n\n## 우리\n");
  await writeFile(join(root, alt), "# 문서 2\n");
  await writeFile(join(root, file), original);
});
afterEach(() => rm(root, { recursive: true, force: true }));

it("같은 파일의 두 링크만 바꾸고 별칭과 소제목, 임베드, BOM 및 개행을 보존한 뒤 원본을 복원한다", async () => {
  const before = await report();
  expect(before).toHaveLength(3);
  expect(before[0].menu!.options.map((x) => x.target)).toEqual([dest]);
  const selection = await pick();
  const preview = await relink(root, selection);
  expect(preview).toMatchObject({ preview: true, patchesApplied: 2, filesChanged: 1, backupsWritten: 0 });
  expect(await readdir(root)).not.toContain(".notes");
  expect(await read()).toBe(original);
  const changed = await relink(root, selection, true);
  expect(changed.planId).toBe(preview.planId);
  expect(changed.backupsWritten).toBe(1);
  expect(await read()).toBe(
    original.replace("[[공유#", "[[../가/공유.md#").replace("![[공유|", "![[../나/공유.md|"),
  );
  expect(await report()).toHaveLength(1);
  await expect(relink(root, selection, true)).rejects.toThrow();
  expect((await restore(root, changed.planId, true)).count).toBe(1);
  expect(await read()).toBe(original);
});

it("선택이 없는 파일, 중복과 임의 경로, 치환문 주입, 없는 소제목을 거부한다", async () => {
  const selection = await pick();
  const row = selection.links[0];
  for (const links of [
    [],
    [row, row],
    [{ ...row, target: "../단서.md" }],
    [{ ...row, file: alt }],
    [{ ...row, target: alt }],
    [{ ...row, replacement: "제멋대로" }],
  ]) {
    await expect(relink(root, { ...selection, links }, true)).rejects.toThrow();
  }
  await expect(relink(root, { ...selection, format: "maedeup/1" }, true)).rejects.toThrow();
  expect(await read()).toBe(original);
  expect(await history(root)).toEqual([]);
});

it.each([file, dest, alt])("보고서 이후 원본 또는 후보 변경을 감지한다 (%s)", async (path) => {
  const selection = await pick();
  const text = (await readFile(join(root, path), "utf8")) + "\n이후 편집";
  await writeFile(join(root, path), text);
  await expect(relink(root, selection, true)).rejects.toThrow();
  expect(await read()).toBe(path === file ? text : original);
  expect(await history(root)).toEqual([]);
});

it("쓰기 잠금과 제목, 소제목 속 링크를 존중한다", async () => {
  const selection = await pick();
  await locked(root, async () => {
    await expect(relink(root, selection, true)).rejects.toThrow();
  });
  await writeFile(join(root, file), "# [[공유]]\n\n## [[공유]]\n\n[[공유#없는 절]]");
  expect(await report()).toEqual([]);
});

it("같은 이름의 다른 파일을 상대 경로로 연결하고 나머지 연결은 유지한다", async () => {
  await writeFile(join(root, "공유.md"), "# 루트\n");
  await writeFile(join(root, "보기.md"), "[[공유]] [[가/공유.md]]");
  const row = (await report()).find((x) => x.path === "보기.md")!;
  const links = [{ file: row.path, id: row.menu!.id, target: "공유.md" }];
  await relink(root, { format: "maedeup-links/1", links }, true);
  expect(await readFile(join(root, row.path), "utf8")).toBe("[[./공유.md]] [[가/공유.md]]");
});
