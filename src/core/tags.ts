import type { NotesConfig } from "../shared/types.js";

export function normalizeTag(raw: string, config: NotesConfig): { normalized: string; usedAlias: boolean } {
  const trimmed = raw.trim();
  const alias =
    config.tags.aliases[trimmed] ??
    config.tags.aliases[trimmed.toLowerCase()] ??
    config.tags.aliases[trimmed.toUpperCase()];
  const usedAlias = typeof alias === "string";
  const base = (alias ?? trimmed)
    .replaceAll(/[\s_]+/g, "-")
    .replaceAll(/[^\p{L}\p{N}\uAC00-\uD7A3/-]+/gu, "")
    .toLowerCase()
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "");
  return { normalized: base, usedAlias };
}

export function extractFrontmatterTagStrings(frontmatterData: unknown): string[] {
  if (!frontmatterData || typeof frontmatterData !== "object" || Array.isArray(frontmatterData)) return [];
  const rec = frontmatterData as Record<string, unknown>;
  const v = rec.tags ?? rec.tag;
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string") as string[];
  return [];
}

