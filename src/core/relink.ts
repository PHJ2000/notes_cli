import { linkMenus, type Choice, type Menu } from "./linkChoices.js";
import type { ParsedNote, NotesConfig } from "../shared/types.js";
import { isRecord } from "../shared/record.js";
import { compareString } from "../shared/stable.js";
import { sha256Hex, stripUtf8Bom } from "./fsutil.js";
import { resolveAllLinks } from "./resolver.js";
import { parseNote } from "./parser.js";
import { assemblePlan, editOperation } from "./planner.js";
import { prepare } from "./applier.js";
import { applyChanges, locked, source, type Change } from "./transaction.js";
import { scanConfiguredVault } from "./scanner.js";

function decide(selection: unknown, menus: Map<string, Menu>) {
  if (
    !isRecord(selection) ||
    selection.format !== "maedeup-links/1" ||
    !Array.isArray(selection.links) ||
    !selection.links.length ||
    selection.links.length > menus.size
  ) {
    throw Error("선택한 링크가 없거나 검토 시점과 달라졌습니다. 보고서를 다시 확인하세요.");
  }
  const seen = new Set<string>();
  const chosen: Choice[] = [];
  for (const row of selection.links) {
    if (
      !isRecord(row) ||
      typeof row.id !== "string" ||
      seen.has(row.id) ||
      Object.keys(row).some((k) => !["id", "file", "target"].includes(k))
    ) {
      throw Error("링크 선택이 중복되었거나 형식이 올바르지 않습니다.");
    }
    const menu = menus.get(row.id);
    const option = menu?.options.find((o) => o.target === row.target);
    if (!menu || menu.note.id !== row.file || !option)
      throw Error("원본이나 목적지가 달라졌습니다. 보고서를 다시 만드세요.");
    seen.add(row.id);
    chosen.push({ ...menu, ...option });
  }
  return chosen.sort((a, b) => compareString(a.note.id, b.note.id) || a.position - b.position);
}

function verify(notes: ParsedNote[], config: NotesConfig, changes: Change[], chosen: Choice[]) {
  const updates = new Map(changes.map((c) => [c.file, c]));
  const draft = notes.map((note) => {
    const change = updates.get(note.id);
    if (!change) return note;
    const contentBytes = stripUtf8Bom(change.after).content;
    const next = parseNote({ config, meta: note.meta, contentBytes, text: contentBytes.toString() });
    if (
      next.title !== note.title ||
      next.links.length !== note.links.length ||
      next.headings.length !== note.headings.length ||
      next.headings.some((h, i) => h.text !== note.headings[i].text)
    ) {
      throw Error("제목이나 다른 연결에 영향을 줄 수 있어 중단했습니다. " + note.id);
    }
    return next;
  });
  const resolved = new Map(resolveAllLinks(draft, config).map((n) => [n.id, n]));
  for (const { note, position, target, preview } of chosen) {
    const actual = resolved.get(note.id)?.links[position];
    if (actual?.raw !== preview || actual.resolved?.status !== "ok" || actual.resolved.path !== target)
      throw Error("선택한 목적지를 고유하게 확인할 수 없습니다. " + note.id);
  }
}

export async function relink(root: string, selection: unknown, write = false) {
  async function run() {
    const {
      config,
      index: { notes },
    } = await scanConfiguredVault(root, root);
    const chosen = decide(selection, linkMenus(root, notes));
    const plan = assemblePlan(
      root,
      chosen.map(({ note, link, preview, id }) =>
        editOperation(note, [{ span: link.span, replacement: preview }], "high", {
          ruleId: "LNK-040",
          issueRef: id,
        }),
      ),
    );
    const { changes, patchesApplied } = await prepare(root, plan);
    if (patchesApplied !== chosen.length) throw Error("선택한 링크 수를 확인하세요.");
    verify(notes, config, changes, chosen);
    if (write) {
      const hashes = new Map(notes.map((n) => [n.id, n.meta.contentHash]));
      for (const target of new Set(chosen.map((o) => o.target))) {
        const { content } = stripUtf8Bom((await source(root, target)).bytes);
        if (sha256Hex(content) !== hashes.get(target)) throw Error("목적지가 변경됐습니다. " + target);
      }
    }
    return {
      preview: !write,
      filesChanged: changes.length,
      patchesApplied,
      planId: plan.planId,
      backupsWritten: write ? await applyChanges(root, plan.planId, changes) : 0,
      links: chosen.map(({ note, link, target, preview }) => ({
        file: note.id,
        before: link.raw,
        after: preview,
        target,
      })),
    };
  }
  return write ? locked(root, run) : run();
}
