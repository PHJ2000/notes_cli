import fs from "node:fs/promises";
import path from "node:path";
import { sha256Hex, ensureNotesDir, writeJsonFile } from "./fsutil.js";
import { stableJsonStringify } from "../shared/stable.js";
import {
  atomic,
  codeOf,
  directory,
  notePath,
  under,
  readBytes,
  readInternal,
  writeNew,
} from "./vault.js";

export type Change = { file: string; before: Buffer; after: Buffer; mode: number };
type Stamp = { file: string; before: string; after: string };
type State = "pending" | "applied" | "restored" | "interrupted";
export type Receipt = {
  version: 1;
  planId: string;
  files: Stamp[];
  state: State;
  at: string;
  checksum: string;
};

function identifier(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw Error("유효하지 않은 작업 ID입니다.");
  return id;
}
function receiptDigest(planId: string, files: Stamp[]) {
  return sha256Hex(Buffer.from(stableJsonStringify({ planId, files })));
}
function relative(planId: string, file: string) {
  return "backup/" + identifier(planId) + "/" + notePath(file);
}
async function receiptPath(root: string, id: string, create = false) {
  return under(root, ".notes/history/" + identifier(id) + ".json", { create, internal: true });
}
export async function readReceipt(root: string, id: string): Promise<Receipt> {
  const raw = await readInternal(root, "history/" + identifier(id) + ".json");
  const r = JSON.parse(raw.toString()) as Receipt;
  if (
    !r ||
    r.version !== 1 ||
    r.planId !== id ||
    !Array.isArray(r.files) ||
    r.files.length > 20000 ||
    r.files.length !== new Set(r.files.map((f) => notePath(f.file))).size ||
    !r.files.every((f) => /^[0-9a-f]{64}$/.test(f.before) && /^[0-9a-f]{64}$/.test(f.after)) ||
    !["pending", "applied", "restored", "interrupted"].includes(r.state) ||
    typeof r.at !== "string" ||
    !Number.isFinite(Date.parse(r.at)) ||
    receiptDigest(id, r.files) !== r.checksum
  )
    throw Error("기록을 확인할 수 없어 작업을 중지했습니다.");
  return r;
}
export async function history(root: string) {
  await directory(root);
  const items = [];
  let dir: string;
  try {
    dir = path.dirname(await receiptPath(root, "check"));
  } catch (e) {
    if (codeOf(e) === "ENOENT") return [];
    throw e;
  }
  for (const entry of await fs.readdir(dir)) {
    if (!entry.endsWith(".json")) continue;
    const r = await readReceipt(root, entry.slice(0, -5));
    items.push({ planId: r.planId, at: r.at, state: r.state, count: r.files.length });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

export async function locked<T>(root: string, task: () => Promise<T>): Promise<T> {
  const dir = await ensureNotesDir(root);
  const file = path.join(dir, "write.lock");
  try {
    await writeNew(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  } catch (e) {
    if (codeOf(e) === "EEXIST") throw Error("다른 작업이 진행 중입니다. .notes/write.lock을 확인하세요.");
    throw e;
  }
  try {
    return await task();
  } finally {
    await fs.unlink(file);
  }
}

export async function source(root: string, file: string) {
  const full = await under(root, notePath(file));
  const { bytes, stat } = await readBytes(full);
  return { full, bytes, mode: stat.mode & 0o777 };
}
async function verify(root: string, entry: Change, expected: Buffer) {
  const { bytes, mode, full } = await source(root, entry.file);
  if (!expected.equals(bytes) || entry.mode !== mode)
    throw Error("변경된 파일을 발견하여 멈췄습니다. " + entry.file);
  return full;
}
async function swap(root: string, entry: Change, undo = false) {
  const expected = undo ? entry.after : entry.before;
  const content = undo ? entry.before : entry.after;
  const file = await verify(root, entry, expected);
  await atomic(file, content, entry.mode, async () => {
    await verify(root, entry, expected);
  });
}
async function record(root: string, receipt: Receipt, state: State) {
  const file = await receiptPath(root, receipt.planId, true);
  await writeJsonFile(file, { ...receipt, state, at: new Date().toISOString() });
}
async function commit(root: string, changes: Change[], receipt: Receipt, final: "applied" | "restored") {
  const done: Change[] = [];
  for (const entry of changes) await verify(root, entry, entry.before);
  await record(root, receipt, "pending");
  try {
    for (const entry of changes) {
      await swap(root, entry);
      done.push(entry);
    }
    await record(root, receipt, final);
  } catch (e) {
    const manual: string[] = [];
    for (const entry of done.reverse()) {
      try {
        await swap(root, entry, true);
      } catch {
        manual.push(entry.file);
      }
    }
    await record(root, receipt, "interrupted").catch(() => {});
    if (manual.length)
      throw Error(
        "일부 파일이 작업 도중 바뀌어 되돌리지 않았습니다. 원본 백업과 대조하세요. " + manual.join(", "),
        { cause: e },
      );
    throw e;
  }
}

// The CLI has re-derived the plan from current sources. Back up every input before the first rename.
export async function applyChanges(root: string, planId: string, changes: Change[]) {
  identifier(planId);
  const files = changes.map((c) => ({ file: c.file, before: sha256Hex(c.before), after: sha256Hex(c.after) }));
  const receipt: Receipt = {
    version: 1,
    planId,
    files,
    state: "pending",
    at: new Date().toISOString(),
    checksum: receiptDigest(planId, files),
  };
  let backups = 0;
  for (const c of changes) {
    const backup = await under(root, ".notes/" + relative(planId, c.file), { internal: true, create: true });
    try {
      await writeNew(backup, c.before);
      backups++;
    } catch (e) {
      if (codeOf(e) !== "EEXIST") throw e;
    }
    if (!(await readBytes(backup)).bytes.equals(c.before))
      throw Error("저장된 백업과 원본이 다릅니다. " + c.file);
  }
  if (changes.length) await commit(root, changes, receipt, "applied");
  return backups;
}
export async function originalBytes(root: string, id: string, item: Stamp) {
  const file = await under(root, ".notes/" + relative(id, item.file), { internal: true });
  const { bytes } = await readBytes(file);
  if (sha256Hex(bytes) !== item.before) throw Error("원본 백업을 확인할 수 없습니다. " + item.file);
  return bytes;
}
export const MAX_RESTORE_BYTES = 512 * 1024 * 1024;
export async function restore(root: string, id: string, write = false) {
  async function run() {
    const receipt = await readReceipt(root, id);
    const changes: Change[] = [];
    let bytes = 0;
    for (const item of receipt.files) {
      const original = await originalBytes(root, id, item);
      const current = await source(root, item.file);
      if (current.bytes.equals(original)) continue;
      if (sha256Hex(current.bytes) !== item.after)
        throw Error("수정 이후 편집한 파일은 덮어쓰지 않습니다. " + item.file);
      bytes += original.length + current.bytes.length;
      if (bytes > MAX_RESTORE_BYTES) throw Error("복원 범위가 너무 큽니다.");
      changes.push({ file: item.file, before: current.bytes, after: original, mode: current.mode });
    }
    if (write && changes.length) await commit(root, changes, receipt, "restored");
    else if (write && receipt.state !== "restored") await record(root, receipt, "restored");
    return { planId: id, preview: !write, count: changes.length, files: changes.map((c) => c.file) };
  }
  return write ? locked(root, run) : run();
}
