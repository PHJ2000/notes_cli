import { readBytes, under, notePath, atomic, MAX_REPORT } from "./vault.js";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { stableJsonStringify } from "../shared/stable.js";
import type { Eol, NoteMeta } from "../shared/types.js";

export function toPosixPath(p: string): string {
  return p.replaceAll("\\", "/");
}

export function sha256Hex(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export function detectEol(text: string): Eol {
  return text.includes("\r\n") ? "CRLF" : "LF";
}

export function eolToString(eol: Eol): string {
  return eol === "CRLF" ? "\r\n" : "\n";
}

export function stripUtf8Bom(bytes: Buffer): { encoding: "utf8" | "utf8-bom"; bom: Buffer; content: Buffer } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: "utf8-bom", bom: bytes.subarray(0, 3), content: bytes.subarray(3) };
  }
  return { encoding: "utf8", bom: Buffer.alloc(0), content: bytes };
}

export type ReadTextResult = {
  meta: NoteMeta;
  absFsPath: string;
  bom: Buffer;
  contentBytes: Buffer; // BOM-stripped bytes
  text: string; // decoded from BOM-stripped bytes
};

function joinPosix(root: string, relPosixPath: string): string {
  const r = toPosixPath(root).replaceAll(/\/+$/g, "");
  const p = toPosixPath(relPosixPath).replaceAll(/^\/+/g, "");
  if (r.length === 0) return p;
  return `${r}/${p}`;
}

export async function readTextFileWithMeta(
  vaultAbsPath: string,
  relPath: string,
  rootForOutput = vaultAbsPath,
): Promise<ReadTextResult> {
  const absFsPath = await under(vaultAbsPath, notePath(relPath));
  const { stat, bytes } = await readBytes(absFsPath);
  const { encoding, bom, content } = stripUtf8Bom(bytes);
  const text = content.toString("utf8");
  const eol = detectEol(text);
  const hasFinalNewline = content.length > 0 ? content[content.length - 1] === 0x0a : false;
  const contentHash = sha256Hex(content);
  const meta: NoteMeta = {
    path: toPosixPath(relPath),
    absPath: joinPosix(rootForOutput, relPath),
    // Keep index outputs deterministic: avoid volatile filesystem mtimes in snapshots.
    mtimeMs: 0,
    size: stat.size,
    encoding,
    eol,
    hasFinalNewline,
    contentHash,
  };
  return { meta, absFsPath, bom, contentBytes: content, text };
}

export async function ensureDir(absDirPath: string): Promise<void> {
  await fs.mkdir(absDirPath, { recursive: true });
}

export function notesDir(vaultAbsPath: string): string {
  return path.join(vaultAbsPath, ".notes");
}

export async function ensureNotesDir(vaultAbsPath: string): Promise<string> {
  const dir = notesDir(vaultAbsPath);
  await under(vaultAbsPath, ".notes/index.json", { internal: true, create: true });
  return dir;
}

export async function writeJsonFile(absPath: string, value: unknown): Promise<void> {
  const json = stableJsonStringify(value, 2);
  if (Buffer.byteLength(json) > MAX_REPORT) throw Error("결과가 96 MiB를 초과합니다. 범위를 줄여 주세요.");
  await atomic(absPath, json);
}
