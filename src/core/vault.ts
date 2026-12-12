import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isUtf8 } from "node:buffer";

export const MAX_NOTE = 8 * 1024 * 1024;
export const MAX_REPORT = 96 * 1024 * 1024;
const MAX_ITEMS = 150000;
export const reserved = new Set([".notes", ".git", ".obsidian", ".trash", "node_modules"]);
export function codeOf(e: unknown): string | undefined {
  return (e as NodeJS.ErrnoException)?.code;
}
export function safeRelative(rel: string, internal = false) {
  if (
    typeof rel !== "string" ||
    !rel ||
    rel.length > 3000 ||
    /[\x00-\x1f\x7f:\\]/.test(rel) ||
    path.win32.isAbsolute(rel)
  )
    throw Error("허용되지 않는 상대 경로입니다.");
  const parts = rel.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (
      !part ||
      part === "." ||
      part === ".." ||
      /[. ]$/.test(part) ||
      /^(?:con|prn|nul|aux|com\d|lpt\d)(?:\.|$)/i.test(part) ||
      (reserved.has(part.toLowerCase()) && !(internal && i === 0 && part === ".notes"))
    )
      throw Error("보관함의 일반 파일 경로만 허용합니다.");
  }
  return rel;
}
export function notePath(rel: string) {
  if (!/\.md$/i.test(safeRelative(rel))) throw Error("Markdown 노트만 수정할 수 있습니다.");
  return rel;
}
export async function directory(dir: string) {
  const item = await fs.lstat(dir);
  if (!item.isDirectory() || item.isSymbolicLink())
    throw Error("일반 디렉터리가 필요합니다. 심볼릭 링크는 사용하지 않습니다.");
}
export async function under(root: string, rel: string, options: { create?: boolean; internal?: boolean } = {}) {
  safeRelative(rel, options.internal);
  let dir = path.resolve(root);
  await directory(dir);
  const parts = rel.split("/");
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part);
    if (options.create)
      try {
        await fs.mkdir(dir, { mode: 0o700 });
      } catch (e) {
        if (codeOf(e) !== "EEXIST") throw e;
      }
    await directory(dir);
  }
  return path.join(dir, parts.at(-1)!);
}
export async function regular(file: string) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
    throw Error("일반 파일만 처리합니다. 연결된 파일은 지원하지 않습니다.");
  return stat;
}
export async function readBytes(file: string, limit = MAX_NOTE) {
  const meta = await regular(file);
  if (meta.size > limit) throw Error("파일이 크기 제한을 넘습니다. " + path.basename(file));
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.ino !== meta.ino ||
      opened.dev !== meta.dev ||
      opened.size > limit ||
      opened.nlink !== 1
    )
      throw Error("읽는 도중 파일이 변경되었습니다.");
    const bytes = await handle.readFile();
    if (bytes.length > limit || !isUtf8(bytes) || bytes.includes(0))
      throw Error("UTF-8 텍스트를 확인하세요. " + path.basename(file));
    return { stat: opened, bytes };
  } finally {
    await handle.close();
  }
}
export async function readInternal(root: string, rel: string) {
  return (await readBytes(await under(root, ".notes/" + rel, { internal: true }), MAX_REPORT)).bytes;
}
export async function writeNew(file: string, data: Buffer | string, mode = 0o600) {
  const stream = await fs.open(file, "wx", mode);
  try {
    await stream.writeFile(data);
    if (process.platform !== "win32") await stream.chmod(mode);
    await stream.sync();
  } catch (e) {
    await stream.close();
    await fs.unlink(file).catch(() => {});
    throw e;
  }
  await stream.close();
}
// Replace in the same directory, preserving existing note permissions. Never unlink the note.
export async function atomic(file: string, data: Buffer | string, mode = 0o600, check?: () => Promise<void>) {
  const dir = path.dirname(file);
  await directory(dir);
  try {
    await regular(file);
  } catch (e) {
    if (codeOf(e) !== "ENOENT") throw e;
  }
  const tmp = path.join(dir, ".notes-" + randomUUID() + ".tmp");
  await writeNew(tmp, data, mode);
  try {
    if (check) await check();
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.unlink(tmp).catch(() => {});
    throw e;
  }
}
export async function walk(
  root: string,
  accept: (rel: string) => boolean,
  skip: (rel: string) => boolean = () => false,
) {
  const todo = [""],
    out: string[] = [];
  let seen = 0;
  while (todo.length) {
    const dir = todo.pop()!;
    const abs = dir ? path.join(root, dir) : root;
    await directory(abs);
    for (const item of await fs.readdir(abs, { withFileTypes: true })) {
      if (++seen > MAX_ITEMS) throw Error("폴더가 너무 큽니다. 검사할 폴더 범위를 좁혀 주세요.");
      if (reserved.has(item.name.toLowerCase()) || item.isSymbolicLink()) continue;
      const rel = dir ? dir + "/" + item.name : item.name;
      if (skip(rel)) continue;
      if (item.isDirectory()) todo.push(safeRelative(rel));
      else if (item.isFile() && accept(rel)) out.push(safeRelative(rel));
    }
  }
  return out.sort();
}
