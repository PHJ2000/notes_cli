import fs from "node:fs/promises";
import path from "node:path";
import { sha256Hex } from "./fsutil.js";
import { MAX_RESTORE_BYTES, originalBytes, readReceipt, source } from "./transaction.js";
import { codeOf, directory, notePath, readBytes, under, writeNew } from "./vault.js";

type OriginalState = "valid" | "missing" | "invalid";
type NoteState = "original" | "applied" | "edited" | "missing" | "unreadable";
type Finding = { file: string; backup: OriginalState; current: NoteState };

// Read both sides independently. One missing note should not hide a damaged
// backup or a later edit elsewhere in the same operation.
export async function inspectRestore(root: string, id: string) {
  const receipt = await readReceipt(root, id);
  let writeLock = false;
  try {
    await fs.lstat(await under(root, ".notes/write.lock", { internal: true }));
    writeLock = true;
  } catch (err) {
    if (codeOf(err) !== "ENOENT") throw err;
  }
  const items: Finding[] = [];
  let bytes = 0;
  let copyBytes = 0;
  for (const item of receipt.files) {
    let backup: OriginalState = "valid";
    let current: NoteState;
    let length = 0;
    try {
      length = (await originalBytes(root, id, item)).length;
      copyBytes += length;
    } catch (err) {
      backup = codeOf(err) === "ENOENT" ? "missing" : "invalid";
    }
    try {
      const live = await source(root, item.file);
      const digest = sha256Hex(live.bytes);
      current = digest === item.before ? "original" : digest === item.after ? "applied" : "edited";
      if (current === "applied") bytes += length + live.bytes.length;
    } catch (err) {
      current = codeOf(err) === "ENOENT" ? "missing" : "unreadable";
    }
    items.push({ file: item.file, backup, current });
  }
  const verified = items.every((entry) => entry.backup === "valid");
  const safe = items.every((entry) => entry.current === "original" || entry.current === "applied");
  return {
    planId: id,
    preview: true,
    state: receipt.state,
    count: items.length,
    pending: items.filter((i) => i.current === "applied").length,
    writeLock,
    canRestore: !writeLock && verified && safe && bytes <= MAX_RESTORE_BYTES,
    canCopy: verified && copyBytes <= MAX_RESTORE_BYTES,
    items,
  };
}

async function externalParent(root: string, input: string) {
  if (!input.trim()) throw Error("복사본을 보관할 폴더를 지정하세요.");
  const dir = path.resolve(input);
  await directory(root);
  await directory(dir);
  const parent = await fs.realpath(dir);
  const rel = path.relative(await fs.realpath(root), parent);
  if (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel))
    throw Error("복사본은 보관함 밖의 기존 폴더에만 만들 수 있습니다.");
  return parent;
}

// Always create a fresh private directory. Never restore into live paths here,
// including when a live note was deleted, linked or subsequently edited.
export async function copyOriginals(
  root: string,
  id: string,
  parent: string,
  write = false,
  selected?: string[],
) {
  const receipt = await readReceipt(root, id);
  const destination = await externalParent(root, parent);
  const filter = selected ? new Set(selected.map(notePath)) : null;
  const entries = receipt.files.filter((item) => !filter || filter.has(item.file));
  if (!entries.length || (filter && (filter.size !== selected?.length || filter.size !== entries.length)))
    throw Error("중복 없이 해당 작업에 포함된 노트를 선택하세요.");

  // Bound memory to one original at a time. Verify the whole selection before
  // creating a directory, then revalidate the bytes as they are copied.
  let bytes = 0;
  for (const item of entries) {
    bytes += (await originalBytes(root, id, item)).length;
    if (bytes > MAX_RESTORE_BYTES)
      throw Error("한 번에 복사할 수 있는 범위를 넘었습니다. --file로 나누세요.");
  }
  const result = {
    planId: id,
    preview: !write,
    count: entries.length,
    files: entries.map((item) => item.file),
    bytes,
    parent: destination,
  };
  if (!write) return { ...result, directory: null };

  const folder = await fs.mkdtemp(path.join(destination, "notes-originals-" + id.slice(0, 12) + "-"));
  const marker = path.join(folder, ".incomplete");
  try {
    await writeNew(marker, "복사가 끝나지 않았습니다. 이 폴더의 파일을 원본으로 사용하지 마세요.\n");
    for (const item of entries) {
      const saved = await originalBytes(root, id, item);
      const file = await under(folder, notePath(item.file), { create: true });
      await writeNew(file, saved);
      if (sha256Hex((await readBytes(file)).bytes) !== item.before)
        throw Error("복사본의 내용이 다릅니다. " + item.file);
    }
    if ((await readReceipt(root, id)).checksum !== receipt.checksum)
      throw Error("복사 중 작업 기록이 변경되었습니다.");
    await fs.unlink(marker);
  } catch (cause) {
    // Keep the marker after a write failure. Do not recursively remove files
    // that another program may already have placed in this directory.
    throw Error("복사를 완료하지 못했습니다. 보관함은 그대로입니다. 미완료 폴더  " + folder, { cause });
  }
  return { ...result, directory: folder };
}
