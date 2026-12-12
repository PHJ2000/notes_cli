import fs from "node:fs/promises";
import path from "node:path";

import type { ApplyResult, Operation, Patch, Plan } from "../shared/types.js";
import { compareString } from "../shared/stable.js";
import { ensureDir, sha256Hex, stripUtf8Bom } from "./fsutil.js";
import { applyPatchesToBytes, validatePatches } from "./span.js";

export type ApplyOptions = {
  backups?: boolean;
};

export async function applyPlan(
  vaultAbsPath: string,
  plan: Plan,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  const backups = options.backups ?? true;

  const ops = [...plan.operations].sort(
    (a, b) => compareString(a.filePath, b.filePath) || compareString(a.opId, b.opId),
  );
  const byFile = new Map<string, Operation[]>();
  for (const op of ops) {
    const list = byFile.get(op.filePath) ?? [];
    list.push(op);
    byFile.set(op.filePath, list);
  }

  let filesChanged = 0;
  let patchesApplied = 0;
  let backupsWritten = 0;

  for (const [filePath, fileOps] of [...byFile.entries()].sort(([a], [b]) => compareString(a, b))) {
    const absPath = path.join(vaultAbsPath, filePath);
    const originalBytes = await fs.readFile(absPath);
    const { bom, content: contentBytes } = stripUtf8Bom(originalBytes);
    const currentHash = sha256Hex(contentBytes);

    const expected = uniquePrecondition(fileOps);
    if (currentHash !== expected) throw new Error(`Precondition failed for ${filePath}: contentHash mismatch`);

    const combinedPatches = combinePatches(fileOps);
    validatePatches(combinedPatches, contentBytes.length);
    let updatedContentBytes = applyPatchesToBytes(contentBytes, combinedPatches);

    updatedContentBytes = preserveFinalNewline(contentBytes, updatedContentBytes);

    const updatedBytes = bom.length > 0 ? Buffer.concat([bom, updatedContentBytes]) : updatedContentBytes;

    if (backups) {
      const backupAbsPath = backupPathFor(vaultAbsPath, plan.planId, filePath);
      await ensureDir(path.dirname(backupAbsPath));
      try {
        await fs.stat(backupAbsPath);
      } catch {
        await fs.writeFile(backupAbsPath, originalBytes);
        backupsWritten += 1;
      }
    }

    await writeFileAtomicWithRollback(absPath, updatedBytes, expected);

    filesChanged += 1;
    patchesApplied += combinedPatches.length;
  }

  return { filesChanged, patchesApplied, backupsWritten };
}

function uniquePrecondition(ops: Operation[]): string {
  const set = new Set(ops.map((o) => o.precondition.contentHash));
  if (set.size !== 1) throw new Error("Plan operations for a file must share the same precondition hash");
  return [...set][0]!;
}

function combinePatches(ops: Operation[]): Patch[] {
  const patches = ops.flatMap((o) => o.patches);
  return [...patches].sort((a, b) => b.span.start - a.span.start || b.span.end - a.span.end);
}

function backupPathFor(vaultAbsPath: string, planId: string, filePath: string): string {
  return path.join(vaultAbsPath, ".notes", "backup", planId, filePath);
}

function preserveFinalNewline(original: Buffer, updated: Buffer): Buffer {
  const originalHas = original.length > 0 && original[original.length - 1] === 0x0a;
  const updatedHas = updated.length > 0 && updated[updated.length - 1] === 0x0a;
  const usesCrlf = original.includes(Buffer.from("\r\n", "utf8"));
  const eolBytes = usesCrlf ? Buffer.from("\r\n", "utf8") : Buffer.from("\n", "utf8");

  if (originalHas && !updatedHas) return Buffer.concat([updated, eolBytes]);
  if (!originalHas && updatedHas) {
    if (usesCrlf && updated.length >= 2 && updated[updated.length - 2] === 0x0d)
      return updated.subarray(0, updated.length - 2);
    return updated.subarray(0, updated.length - 1);
  }
  return updated;
}

async function writeFileAtomicWithRollback(absPath: string, bytes: Buffer, hashHint: string): Promise<void> {
  const dir = path.dirname(absPath);
  const tmp = path.join(dir, `.${path.basename(absPath)}.tmp-${process.pid}-${Date.now()}`);
  const stage = `${absPath}.notes-orig-${hashHint}`;

  await fs.writeFile(tmp, bytes);

  try {
    await fs.rename(absPath, stage);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }

  try {
    await fs.rename(tmp, absPath);
  } catch (err) {
    try {
      await fs.rename(stage, absPath);
    } finally {
      await fs.rm(tmp, { force: true });
    }
    throw err;
  }

  await fs.rm(stage, { force: true });
}
