import { writeComparison } from "../src/report/recovery.js";
import * as util from "node:util";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { copyOriginals, inspectRestore } from "../src/core/recovery.js";
import { history, restore } from "../src/core/transaction.js";
import { runPlan } from "../src/cli/commands/plan.js";
import { runApply } from "../src/cli/commands/apply.js";

const one = "읽기/하루 기록.md",
  two = "바다.md";
const bom = Buffer.from("\ufeff# 새벽\r\n\r\n첫 줄 #TODAY_Test\r\n");
const plain = Buffer.from("# 파도\n\n마지막 줄 #Blue");
let base: string, root: string, parent: string, id: string;
const file = (name: string) => path.join(root, name);
const backup = (name: string) => file(".notes/backup/" + id + "/" + name);

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "maedeup-copy-"));
  root = path.join(base, "기록");
  parent = path.join(base, "별도 폴더");
  await fs.mkdir(parent);
  await fs.mkdir(file("읽기"), { recursive: true });
  await fs.writeFile(file(one), bom);
  await fs.writeFile(file(two), plain);
  await runPlan(root, root);
  const apply = await runApply(root);
  expect(apply.filesChanged).toBe(2);
  id = apply.planId;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(base, { recursive: true, force: true });
});

it("검사와 사본 미리보기는 쓰지 않고, 정상 복원은 원본까지 식별한다", async () => {
  const before = await history(root);
  expect(await inspectRestore(root, id)).toMatchObject({
    state: "applied",
    count: 2,
    canRestore: true,
    canCopy: true,
    pending: 2,
  });
  const preview = await copyOriginals(root, id, parent);
  expect(preview).toMatchObject({ preview: true, bytes: plain.length + bom.length, directory: null });
  expect(await fs.readdir(parent)).toEqual([]);
  expect(await history(root)).toEqual(before);
  await restore(root, id, true);
  const after = await inspectRestore(root, id);
  expect(after.pending).toBe(0);
  expect(after.items.every((item) => item.current === "original")).toBe(true);
  expect(await fs.readFile(file(one))).toEqual(bom);
  expect(await fs.readFile(file(two))).toEqual(plain);
});

it("추가 편집과 삭제를 한 번에 확인하고 현재 파일, 기록과 기존 사본을 보존한다", async () => {
  const receipt = await history(root);
  await fs.writeFile(file(one), "나중에 쓴 글");
  await fs.unlink(file(two));
  const check = await inspectRestore(root, id);
  expect(check.canRestore).toBe(false);
  expect(check.canCopy).toBe(true);
  expect(check.items).toContainEqual({ file: one, current: "edited", backup: "valid" });
  expect(check.items).toContainEqual({ file: two, current: "missing", backup: "valid" });
  await expect(restore(root, id, true)).rejects.toThrow();
  const a = await copyOriginals(root, id, parent, true);
  const b = await copyOriginals(root, id, parent, true);
  expect(a.directory).not.toBe(b.directory);
  for (const folder of [a.directory!, b.directory!]) {
    expect(await fs.readFile(path.join(folder, one))).toEqual(bom);
    expect(await fs.readFile(path.join(folder, two))).toEqual(plain);
    expect(await fs.readdir(folder)).not.toContain(".incomplete");
    if (process.platform !== "win32") {
      expect((await fs.stat(folder)).mode & 0o077).toBe(0);
      expect((await fs.stat(path.join(folder, one))).mode & 0o777).toBe(0o600);
    }
  }
  expect(await fs.readFile(file(one), "utf8")).toBe("나중에 쓴 글");
  await expect(fs.stat(file(two))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await history(root)).toEqual(receipt);
});

it("손상 백업은 복사 전 차단하며 고른 정상 원본만 별도로 복사한다", async () => {
  await fs.writeFile(backup(two), "변조됨");
  const check = await inspectRestore(root, id);
  expect(check.canRestore || check.canCopy).toBe(false);
  expect(check.items.find((i) => i.file === two)?.backup).toBe("invalid");
  await expect(copyOriginals(root, id, parent, true)).rejects.toThrow(/백업/);
  expect(await fs.readdir(parent)).toEqual([]);
  const selected = await copyOriginals(root, id, parent, true, [one]);
  expect(selected.count).toBe(1);
  expect(await fs.readFile(path.join(selected.directory!, one))).toEqual(bom);
  expect(await fs.readdir(selected.directory!)).toEqual(["읽기"]);
  await fs.unlink(backup(two));
  expect((await inspectRestore(root, id)).items.find((i) => i.file === two)?.backup).toBe("missing");
});

it("보관함 내부와 중복, 범위 밖 경로 모두 거절한다", async () => {
  for (const dir of [root, file("읽기"), file(".notes"), "", file("없음")]) {
    await expect(copyOriginals(root, id, dir, true)).rejects.toThrow();
  }
  for (const files of [[one, one], ["../외부.md"], ["모르는 글.md"], [".notes/hidden.md"], []]) {
    await expect(copyOriginals(root, id, parent, true, files)).rejects.toThrow();
  }
  expect(await fs.readdir(parent)).toEqual([]);
});

it.skipIf(process.platform === "win32")("연결된 노트·백업과 경유 경로를 따라가지 않는다", async () => {
  await fs.unlink(file(one));
  await fs.symlink(file(two), file(one));
  await fs.unlink(backup(two));
  await fs.link(backup(one), backup(two));
  const status = await inspectRestore(root, id);
  expect(status.items.find((i) => i.file === one)?.current).toBe("unreadable");
  expect(status.items.every((i) => i.backup === "invalid")).toBe(true);
  await fs.symlink(root, path.join(parent, "우회"));
  await expect(copyOriginals(root, id, path.join(parent, "우회", "읽기"), true)).rejects.toThrow(/보관함 밖/);
  await expect(copyOriginals(root, id, parent, true)).rejects.toThrow();
});

it("쓰기 중단을 완료로 표시하지 않고 같은 백업에서 다시 꺼낸다", async () => {
  const mkdir = fs.mkdir;
  const spy = vi.spyOn(fs, "mkdir").mockImplementation(async (dir, options) => {
    if (String(dir).includes("notes-originals-")) throw Error("일부 쓰기 실패");
    return mkdir(dir, options);
  });
  await expect(copyOriginals(root, id, parent, true)).rejects.toThrow(/미완료/);
  spy.mockRestore();
  const [folder] = await fs.readdir(parent);
  expect(await fs.readdir(path.join(parent, folder))).toContain(".incomplete");
  expect((await inspectRestore(root, id)).canRestore).toBe(true);
  const success = await copyOriginals(root, id, parent, true);
  expect(success.directory).not.toEqual(path.join(parent, folder));
});

it("메타데이터가 변조된 작업은 점검과 복사를 모두 차단한다", async () => {
  const name = file(".notes/history/" + id + ".json");
  const data = JSON.parse(await fs.readFile(name, "utf8"));
  data.files[0].file = "다른 글.md";
  await fs.writeFile(name, JSON.stringify(data));
  await expect(inspectRestore(root, id)).rejects.toThrow(/기록/);
  await expect(copyOriginals(root, id, parent, true)).rejects.toThrow(/기록/);
  expect(await fs.readdir(parent)).toEqual([]);
});

it("남아 있는 쓰기 잠금은 점검만 하고 삭제하지 않는다", async () => {
  const lock = file(".notes/write.lock");
  await fs.writeFile(lock, "기존 쓰기 잠금");
  const result = await inspectRestore(root, id);
  expect(result).toMatchObject({ writeLock: true, canRestore: false, canCopy: true });
  await expect(restore(root, id, true)).rejects.toThrow(/작업이 진행/);
  expect(await fs.readFile(lock, "utf8")).toBe("기존 쓰기 잠금");
});

it("비교 보고서는 선택한 차이만 안전하게 저장하고 노트와 내역을 그대로 둔다", async () => {
  const out = path.join(parent, "확인.html");
  const live = "\ufeff# 새벽\r\n\r\n</script><img src=x> 편집";
  await fs.writeFile(file(one), live);
  const receipt = await history(root);
  const result = await writeComparison(root, id, out, [one]);
  expect(result).toMatchObject({ count: 1, edited: 1, path: out });
  expect(JSON.stringify(result)).not.toContain("편집");
  const html = await fs.readFile(out, "utf8");
  expect(html).not.toContain(two);
  expect(html).not.toContain("새벽");
  expect(html).not.toContain("<img");
  if (typeof util.diff === "function") expect(html).toContain("\\u003cimg");
  else expect(html).toContain("22.15");
  if (process.platform !== "win32") expect((await fs.stat(out)).mode & 0o777).toBe(0o600);
  expect(await fs.readFile(file(one), "utf8")).toBe(live);
  expect(await history(root)).toEqual(receipt);
  await expect(writeComparison(root, id, out)).rejects.toMatchObject({ code: "EEXIST" });
  expect(await fs.readFile(out, "utf8")).toBe(html);
});

it("비교 전에 보고서 경로, 항목 누락과 중복을 거른다", async () => {
  for (const dest of ["", file("읽기/내역.html"), path.join(parent, "x.htm"), path.join(parent, "x.md")])
    await expect(writeComparison(root, id, dest)).rejects.toThrow();
  const out = path.join(parent, "확인.html");
  for (const files of [[one, one], ["없는.md"], ["../기록.md"]])
    await expect(writeComparison(root, id, out, files)).rejects.toThrow();
  if (process.platform !== "win32") {
    await fs.symlink(root, path.join(parent, "alias"));
    await expect(
      writeComparison(root, id, path.join(parent, "alias", "읽기", "확인.html")),
    ).rejects.toThrow();
  }
  await expect(fs.stat(out)).rejects.toMatchObject({ code: "ENOENT" });
});

it("손상 백업이나 삭제된 노트는 상태만 기록하며 잠금을 표시한다", async () => {
  await fs.writeFile(file(".notes/write.lock"), "held");
  await fs.writeFile(backup(one), "위조된 기록");
  await fs.writeFile(file(one), "읽어도 공개하지 않을 현재 내용");
  await fs.unlink(file(two));
  const out = path.join(parent, "비교.html");
  const report = await writeComparison(root, id, out);
  expect(report).toMatchObject({ count: 2, edited: 1, unavailable: 2, writeLock: true });
  const html = await fs.readFile(out, "utf8");
  expect(html).toContain("쓰기 잠금");
  expect(html).not.toMatch(/위조된 기록|공개하지 않을|마지막 줄/);
});
