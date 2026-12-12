import type { Operation, Plan, ApplyResult } from "../shared/types.js";
import { compareString, stableJsonStringify } from "../shared/stable.js";
import { sha256Hex, stripUtf8Bom } from "./fsutil.js";
import { applyPatchesToBytes } from "./span.js";
import { applyChanges, locked, source, type Change } from "./transaction.js";
import { notePath, MAX_NOTE } from "./vault.js";
import { yamlMap } from "./yaml.js";

export type ApplyOptions = { backups?: true; dryRun?: boolean };
export function subset(plan: Plan, selection?: string[]): Plan {
  if (!selection) return plan;
  const paths = new Set(selection.map(notePath));
  if (paths.size === 0 || paths.size !== selection.length) throw Error("적용할 파일을 중복 없이 선택하세요.");
  const operations = plan.operations.filter((op) => paths.has(op.filePath));
  if (new Set(operations.map((op) => op.filePath)).size !== paths.size)
    throw Error("계획에 없는 파일이 선택되었습니다.");
  if (operations.length === plan.operations.length) return plan;
  const riskCounts: Record<string, number> = {};
  let totalPatches = 0;
  for (const op of operations) {
    totalPatches += op.patches.length;
    riskCounts[op.risk] = (riskCounts[op.risk] ?? 0) + 1;
  }
  const piece = {
    profile: plan.profile,
    root: plan.root,
    operations,
    summary: { totalPatches, filesToEdit: paths.size, riskCounts },
  };
  return { ...piece, planId: sha256Hex(Buffer.from(stableJsonStringify(piece, 0))) };
}

export async function prepare(root: string, plan: Plan) {
  if (
    plan.profile !== "obsidian" ||
    !Array.isArray(plan.operations) ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(plan.planId)
  )
    throw Error("계획 형식을 확인하세요.");
  const groups = new Map<string, Operation[]>();
  for (const op of plan.operations) {
    if (op.type !== "edit_text" || !Array.isArray(op.patches) || !op.patches.length)
      throw Error("예상하지 못한 계획입니다.");
    const key = notePath(op.filePath);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(op);
  }
  const changes: Change[] = [];
  let patchesApplied = 0;
  let size = 0;
  for (const [file, ops] of [...groups].sort(([a], [b]) => compareString(a, b))) {
    const { bytes: before, mode } = await source(root, file);
    const { bom, content } = stripUtf8Bom(before);
    const hash = sha256Hex(content);
    if (!ops.every((op) => op.precondition.contentHash === hash))
      throw Error("Precondition failed · 원본이 변경됐습니다. " + file);
    const patches = ops.flatMap((op) => op.patches);
    const body = preserveFinalNewline(content, applyPatchesToBytes(content, patches));
    if (body.length + bom.length > MAX_NOTE) throw Error("변경 후 노트 크기가 허용 범위를 넘습니다. " + file);
    const text = body.toString();
    if (/^---\r?\n/.test(text)) {
      const raw = text.replace(/^---\r?\n/, "");
      const end = raw.search(/^---[ \t]*\r?$/m);
      if (end < 0) throw Error("변경 후 머리말을 확인할 수 없습니다. " + file);
      yamlMap(raw.slice(0, end));
    }
    const after = bom.length ? Buffer.concat([bom, body]) : body;
    if (before.equals(after)) continue;
    size += before.length + after.length;
    if (size > 512 * 1024 * 1024)
      throw Error("한 번에 적용할 파일이 너무 큽니다. --file로 일부 파일을 지정하세요.");
    changes.push({ file, before, after, mode });
    patchesApplied += patches.length;
  }
  return { changes, patchesApplied };
}
export async function applyPlan(root: string, plan: Plan, options: ApplyOptions = {}): Promise<ApplyResult> {
  const run = async () => {
    const { changes, patchesApplied } = await prepare(root, plan);
    const backupsWritten = options.dryRun ? 0 : await applyChanges(root, plan.planId, changes);
    return { filesChanged: changes.length, patchesApplied, backupsWritten };
  };
  return options.dryRun ? run() : locked(root, run);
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
