import { it, expect, afterEach, beforeEach, vi } from "vitest";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { history, locked, readReceipt, restore } from "../src/core/transaction.js";
import { runPlan } from "../src/cli/commands/plan.js";
import { runApply } from "../src/cli/commands/apply.js";
import { applyPlan } from "../src/core/applier.js";
import { applyPatchesToBytes } from "../src/core/span.js";
let root: string;
const original = { a: "\ufeff# A\r\n\r\n첫 번째 #Test_Tag\r\n", b: "# B\n\n두 번째 #MORE" };
const file = (name: string) => join(root, name);
const read = (name: string) => fs.readFile(file(name), "utf8");
const plan = () => runPlan(root, root);
beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), "maedeup-tx-"));
  await fs.writeFile(file("A.md"), original.a, { mode: 0o600 });
  await fs.writeFile(file("B.md"), original.b);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true });
});
it("ignores stale cached issues and computes patches against fresh bytes", async () => {
  await plan();
  await fs.writeFile(file("A.md"), "새 머리말 #Emoji");
  const next = await plan();
  const result = await runApply(root);
  expect(result.planId).toBe(next.planId);
  expect(await read("A.md")).toContain("새 머리말 #emoji");
});
it("does not start when a later source changed, even via the direct API", async () => {
  await plan();
  await fs.appendFile(file("B.md"), "something new");
  await expect(runApply(root)).rejects.toThrow(/달라졌습니다/);
  await expect(applyPlan(root, JSON.parse(await read(".notes/plan.json")))).rejects.toThrow(/Precondition/);
  expect(await read("A.md")).toBe(original.a);
  expect(await history(root)).toEqual([]);
});
it("does not accept altered plan content or paths", async () => {
  await plan();
  const data = JSON.parse(await read(".notes/plan.json"));
  data.operations[0].patches[0].replacement = "changed";
  await fs.writeFile(file(".notes/plan.json"), JSON.stringify(data));
  await expect(runApply(root)).rejects.toThrow(/달라졌습니다/);
  data.operations[0].filePath = "../outside.md";
  await expect(applyPlan(root, data)).rejects.toThrow(/경로/);
  expect(await read("A.md")).toBe(original.a);
});
it("checks UTF-8 boundaries and non-integral offsets", () => {
  for (const start of [1, 2, 0.5, NaN, Infinity, -1]) {
    expect(() =>
      applyPatchesToBytes(Buffer.from("글"), [{ span: { start, end: start }, replacement: "!" }]),
    ).toThrow();
  }
});
it("supports a dry run, verified recovery and restoration of exact bytes", async () => {
  const { planId } = await plan();
  const dry = await runApply(root, { dryRun: true });
  expect(dry).toMatchObject({ preview: true, filesChanged: 2, backupsWritten: 0 });
  expect(await history(root)).toEqual([]);
  expect(await read("A.md")).toBe(original.a);
  const done = await runApply(root);
  expect(done.backupsWritten).toBe(2);
  if (process.platform !== "win32") expect((await fs.stat(file("A.md"))).mode & 0o777).toBe(0o600);
  const after = await read("A.md");
  expect(after).toMatch(/#test-tag/);
  expect((await restore(root, planId)).count).toBe(2);
  expect(await read("A.md")).toBe(after);
  expect((await restore(root, planId, true)).count).toBe(2);
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
  expect((await restore(root, planId)).count).toBe(0);
  expect((await readReceipt(root, planId)).state).toBe("restored");
});
it("refuses to overwrite newer edits across the entire restore set", async () => {
  const { planId } = await plan();
  await runApply(root);
  const current = await read("A.md");
  await fs.appendFile(file("B.md"), "newer");
  await expect(restore(root, planId, true)).rejects.toThrow(/편집/);
  expect(await read("A.md")).toBe(current);
  expect(await read("B.md")).toMatch(/newer$/);
});
it("does not use corrupted backups or altered receipts", async () => {
  const { planId } = await plan();
  await runApply(root);
  const fileA = await read("A.md");
  await fs.writeFile(file(".notes/backup/" + planId + "/A.md"), "changed");
  await expect(restore(root, planId, true)).rejects.toThrow(/백업/);
  const receipt = await readReceipt(root, planId);
  receipt.files[0].file = "other.md";
  await fs.writeFile(file(".notes/history/" + planId + ".json"), JSON.stringify(receipt));
  await expect(restore(root, planId, true)).rejects.toThrow(/기록/);
  expect(await read("A.md")).toBe(fileA);
});
it("rolls back earlier files on a failed rename and never leaves its own lock", async () => {
  const { planId } = await plan();
  const originalRename = fs.rename;
  vi.spyOn(fs, "rename").mockImplementation(async (a, b) => {
    if (basename(String(b)) === "B.md") throw Error("synthetic interruption");
    await originalRename(a, b);
  });
  await expect(runApply(root)).rejects.toThrow(/interruption/);
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
  expect((await readReceipt(root, planId)).state).toBe("interrupted");
  expect(await fs.readdir(root)).toEqual([".notes", "A.md", "B.md"]);
  await expect(read(".notes/write.lock")).rejects.toMatchObject({ code: "ENOENT" });
});
it("keeps edits made by other programs during rollback", async () => {
  await plan();
  const rename = fs.rename;
  vi.spyOn(fs, "rename").mockImplementation(async (a, b) => {
    if (basename(String(b)) === "B.md") {
      await fs.writeFile(file("A.md"), "external edit");
      throw Error("stop");
    }
    await rename(a, b);
  });
  await expect(runApply(root)).rejects.toThrow(/되돌리지/);
  expect(await read("A.md")).toBe("external edit");
  expect(await read("B.md")).toBe(original.b);
});
it("does not overlap writers", async () => {
  await plan();
  await locked(root, async () => {
    await expect(runApply(root)).rejects.toThrow(/다른 작업/);
    await expect(plan()).rejects.toThrow(/다른 작업/);
  });
  expect((await runApply(root)).filesChanged).toBe(2);
});
it("limits changes to explicitly selected files and checks the selection digest", async () => {
  const { planId } = await plan();
  const choice = { format: "maedeup/1", planId, files: ["A.md"] };
  const selection = file("selection.json");
  await fs.writeFile(selection, JSON.stringify({ ...choice, planId: "incorrect" }));
  await expect(runApply(root, { selection })).rejects.toThrow(/일치/);
  await fs.writeFile(selection, JSON.stringify(choice));
  const preview = await runApply(root, { dryRun: true, file: ["A.md"] });
  const result = await runApply(root, { selection });
  expect(result.planId).toBe(preview.planId);
  expect(result.planId).not.toBe(planId);
  expect(result.files).toEqual(["A.md"]);
  expect(await read("B.md")).toBe(original.b);
  await restore(root, result.planId, true);
  expect(await read("A.md")).toBe(original.a);
});

it("같은 계획의 직접 적용과 명령줄 미리보기는 같은 건수를 반환하고 원본을 유지한다", async () => {
  const { planId } = await plan();
  const saved = JSON.parse(await read(".notes/plan.json"));
  const direct = await applyPlan(root, saved, { dryRun: true });
  const cli = await runApply(root, { dryRun: true });
  expect(direct).toEqual({
    filesChanged: cli.filesChanged,
    patchesApplied: cli.patchesApplied,
    backupsWritten: 0,
  });
  expect(cli).toMatchObject({ planId, preview: true, files: ["A.md", "B.md"] });
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
  expect(await history(root)).toEqual([]);
  const applied = await applyPlan(root, saved);
  expect(applied).toEqual({ ...direct, backupsWritten: 2 });
  await restore(root, planId, true);
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
});

it("계획을 읽기 전에 잠금을 확인하고 선택 검증 실패 시 잠금을 해제한다", async () => {
  await plan();
  const missing = { selection: file("missing.json") };
  await locked(root, async () => {
    await expect(runApply(root, missing)).rejects.toThrow(/다른 작업/);
  });
  await expect(runApply(root, missing)).rejects.toThrow();
  expect(await history(root)).toEqual([]);
  expect((await runApply(root, { file: ["B.md"] })).files).toEqual(["B.md"]);
  expect(await read("A.md")).toBe(original.a);
});

it("미리보기 도중 호출자가 옵션을 재사용해도 선택한 노트와 쓰기 여부를 유지한다", async () => {
  await plan();
  const options = { dryRun: true, file: ["A.md"] };
  const pending = runApply(root, options);
  options.dryRun = false;
  options.file[0] = "B.md";
  const preview = await pending;
  expect(preview).toMatchObject({ preview: true, files: ["A.md"], backupsWritten: 0 });
  expect(await history(root)).toEqual([]);
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
});

it("직접 적용의 미리보기도 호출 시점의 옵션만 사용한다", async () => {
  await plan();
  const saved = JSON.parse(await read(".notes/plan.json"));
  const options = { dryRun: true };
  const pending = applyPlan(root, saved, options);
  options.dryRun = false;
  expect(await pending).toMatchObject({ filesChanged: 2, backupsWritten: 0 });
  expect(await history(root)).toEqual([]);
  expect(await read("A.md")).toBe(original.a);
  expect(await read("B.md")).toBe(original.b);
});
