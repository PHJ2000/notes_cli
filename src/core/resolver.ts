import path from "node:path";

import type { Link, NotesConfig, ParsedNote, ResolveCandidate, ResolveResult } from "../shared/types.js";
import { compareString } from "../shared/stable.js";
import { toPosixPath } from "./fsutil.js";

export function slugifyObsidianHeading(text: string): string {
  return text
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replaceAll(/[\s_]+/g, "-")
    .replaceAll(/[^\p{L}\p{N}-]/gu, "")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "");
}

function normalizeKey(value: string): string {
  return value.trim().normalize("NFC").toLowerCase();
}

function normalizePathKey(value: string): string {
  const p = toPosixPath(value).replaceAll(/^\.\//g, "").trim();
  return p.replace(/\.md$/i, "").normalize("NFC").toLowerCase();
}

function noteStem(note: ParsedNote): string {
  return path.posix.basename(note.meta.path, path.posix.extname(note.meta.path));
}

function aliasesFor(note: ParsedNote): string[] {
  const data = note.frontmatter.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const aliases = (data as Record<string, unknown>).aliases ?? (data as Record<string, unknown>).alias;
  if (typeof aliases === "string") return [aliases];
  if (Array.isArray(aliases)) return aliases.filter((v) => typeof v === "string") as string[];
  return [];
}

export function resolveAllLinks(notes: ParsedNote[], config: NotesConfig): ParsedNote[] {
  const byPath = new Map<string, ParsedNote[]>();
  const byStem = new Map<string, ParsedNote[]>();
  const byTitle = new Map<string, ParsedNote[]>();
  const byAlias = new Map<string, ParsedNote[]>();
  const anchorsById = new Map<string, Set<string>>();

  for (const note of notes) {
    const pathKey = normalizePathKey(note.meta.path);
    byPath.set(pathKey, [...(byPath.get(pathKey) ?? []), note]);

    const stemKey = normalizeKey(noteStem(note));
    byStem.set(stemKey, [...(byStem.get(stemKey) ?? []), note]);

    const titleKey = normalizeKey(note.title);
    byTitle.set(titleKey, [...(byTitle.get(titleKey) ?? []), note]);

    for (const alias of aliasesFor(note)) {
      const aliasKey = normalizeKey(alias);
      byAlias.set(aliasKey, [...(byAlias.get(aliasKey) ?? []), note]);
    }

    anchorsById.set(note.id, new Set(note.headings.map((h) => h.anchor)));
  }

  for (const map of [byPath, byStem, byTitle, byAlias]) {
    for (const [k, v] of map.entries()) v.sort((a, b) => compareString(a.meta.path, b.meta.path));
  }

  return notes.map((note) => {
    const attachments = new Set(note.attachments.map((a) => a.span.start));
    const links = note.links.map((l) => {
      if (l.type === "wiki" && attachments.has(l.span.start))
        return { ...l, resolved: { status: "ignored" as const } };
      if (l.type === "md") return resolveMarkdown(l, note, config, byPath, anchorsById);
      return l.type === "wiki"
        ? resolveWikiLink(l, note, config, { byPath, byStem, byTitle, byAlias, anchorsById })
        : l;
    });
    return { ...note, links };
  });
}

function resolveWikiLink(
  link: Link,
  fromNote: ParsedNote,
  config: NotesConfig,
  idx: {
    byPath: Map<string, ParsedNote[]>;
    byStem: Map<string, ParsedNote[]>;
    byTitle: Map<string, ParsedNote[]>;
    byAlias: Map<string, ParsedNote[]>;
    anchorsById: Map<string, Set<string>>;
  },
): Link {
  const targetTrim = link.targetRaw.trim();
  const anchorTrim = link.anchorRaw ? link.anchorRaw.trim() : "";
  if (anchorTrim.startsWith("^")) return { ...link, resolved: { status: "ignored" } };
  if (!targetTrim && anchorTrim) {
    return {
      ...link,
      resolved: resolveCandidates(fromNote.meta.path, anchorTrim, [fromNote], config, idx.anchorsById),
    };
  }
  if (targetTrim.length === 0) {
    return { ...link, resolved: { status: "ignored" } };
  }

  const targetKey = normalizeKey(targetTrim);
  const candidates = collectCandidates(targetTrim, targetKey, idx, fromNote);
  const resolved = resolveCandidates(targetTrim, anchorTrim, candidates, config, idx.anchorsById);
  return { ...link, resolved };
}

function collectCandidates(
  targetRawTrim: string,
  targetKey: string,
  idx: {
    byPath: Map<string, ParsedNote[]>;
    byStem: Map<string, ParsedNote[]>;
    byTitle: Map<string, ParsedNote[]>;
    byAlias: Map<string, ParsedNote[]>;
  },
  fromNote: ParsedNote,
): ParsedNote[] {
  const set = new Map<string, ParsedNote>();

  const add = (notes: ParsedNote[] | undefined) => {
    if (!notes) return;
    for (const n of notes) set.set(n.id, n);
  };

  const hasSlash = targetRawTrim.includes("/") || targetRawTrim.includes("\\");
  if (hasSlash || /\.md$/i.test(targetRawTrim)) {
    const relative = path.posix.join(path.posix.dirname(fromNote.meta.path), toPosixPath(targetRawTrim));
    if (/^\.{1,2}\//.test(targetRawTrim)) return idx.byPath.get(normalizePathKey(relative)) ?? [];
    add(idx.byPath.get(normalizePathKey(targetRawTrim)));

    if (!set.size) add(idx.byPath.get(normalizePathKey(relative)));
  }

  add(idx.byStem.get(targetKey));
  add(idx.byTitle.get(targetKey));
  add(idx.byAlias.get(targetKey));

  return [...set.values()];
}

function resolveCandidates(
  targetTrim: string,
  anchorTrim: string,
  candidates: ParsedNote[],
  config: NotesConfig,
  anchorsById: Map<string, Set<string>>,
): ResolveResult {
  if (candidates.length === 0) {
    return { status: "broken", reason: "missing_note", candidates: [] };
  }

  const scored = candidates.map((n) => toCandidate(n, targetTrim));
  scored.sort((a, b) => b.score - a.score || compareString(a.path, b.path));

  if (candidates.length > 1) {
    return { status: "ambiguous", candidates: scored.slice(0, 5) };
  }

  const only = scored[0]!;
  if (config.links.validate_anchors && anchorTrim.length > 0) {
    const slug = slugifyObsidianHeading(anchorTrim);
    const anchors = anchorsById.get(only.noteId) ?? new Set<string>();
    if (!anchors.has(slug)) {
      return { status: "broken", reason: "missing_anchor", candidates: [only] };
    }
    return { status: "ok", noteId: only.noteId, path: only.path, anchor: slug };
  }

  return {
    status: "ok",
    noteId: only.noteId,
    path: only.path,
    anchor: anchorTrim.length > 0 ? slugifyObsidianHeading(anchorTrim) : null,
  };
}

function toCandidate(note: ParsedNote, targetTrim: string): ResolveCandidate {
  const hasSlash = targetTrim.includes("/") || targetTrim.includes("\\");
  const targetPathKey = normalizePathKey(
    targetTrim.toLowerCase().endsWith(".md") ? targetTrim : `${targetTrim}.md`,
  );

  const stemKey = normalizeKey(noteStem(note));
  const titleKey = normalizeKey(note.title);
  const targetKey = normalizeKey(targetTrim);
  const aliasKeys = new Set(aliasesFor(note).map(normalizeKey));

  let score = 0;
  if (hasSlash && normalizePathKey(note.meta.path) === targetPathKey) score += 1000;
  if (stemKey === targetKey) score += 100;
  if (titleKey === targetKey) score += 10;
  if (aliasKeys.has(targetKey)) score += 1;

  return { noteId: note.id, path: note.meta.path, title: note.title, score };
}

function resolveMarkdown(
  link: Link,
  from: ParsedNote,
  config: NotesConfig,
  byPath: Map<string, ParsedNote[]>,
  anchors: Map<string, Set<string>>,
): Link {
  if (link.resolved?.status === "external") return link;
  const raw = link.targetRaw
    .trim()
    .replace(/^<([^>]+)>.*$/, "$1")
    .replace(/\s+["'][^"']*["']$/, "");
  if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return link;
  const index = raw.indexOf("#");
  let file = index < 0 ? raw : raw.slice(0, index);
  let hash = index < 0 ? "" : raw.slice(index + 1);
  try {
    file = decodeURIComponent(file.split("?")[0]!).replaceAll("\\", "/");
    hash = decodeURIComponent(hash);
  } catch {
    return link;
  }
  if ((file && !/\.md$/i.test(file)) || hash.startsWith("^")) return link;
  let candidates = [from];
  if (file) {
    const local = path.posix.join(path.posix.dirname(from.meta.path), file);
    const target = file.startsWith("/") ? file.slice(1) : local;
    candidates = byPath.get(normalizePathKey(target)) ?? [];
    if (!candidates.length && !file.startsWith(".")) candidates = byPath.get(normalizePathKey(file)) ?? [];
  }
  return { ...link, resolved: resolveCandidates(file || from.meta.path, hash, candidates, config, anchors) };
}
