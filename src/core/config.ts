import { readBytes, safeRelative, directory } from "./vault.js";
import path from "node:path";

import toml from "toml";

import type { NotesConfig } from "../shared/types.js";

const DEFAULT_CONFIG: NotesConfig = {
  project: {
    include_globs: ["**/*.md"],
    exclude_globs: [".notes/**", ".git/**"],
  },
  profile: { name: "obsidian" },
  tags: {
    canonical: "frontmatter",
    style: "kebab",
    case: "lower",
    aliases: {},
  },
  links: {
    canonical: "wiki",
    validate_anchors: true,
    autofix_broken: false,
  },
  assets: {
    assets_dir: "Assets",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const items = value.filter((v) => typeof v === "string");
  return items.length > 0 ? items : fallback;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function readStringRecord(value: unknown, fallback: Record<string, string>): Record<string, string> {
  if (!isRecord(value)) return fallback;
  const out: Record<string, string> = Object.create(null);
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

export async function loadConfig(vaultAbsPath: string): Promise<NotesConfig> {
  await directory(vaultAbsPath);
  const configPath = path.join(vaultAbsPath, "notes.toml");
  let raw: string;
  try {
    raw = (await readBytes(configPath, 256 * 1024)).bytes.toString("utf8");
  } catch (err: unknown) {
    if (isRecord(err) && (err as { code?: unknown }).code === "ENOENT") return DEFAULT_CONFIG;
    throw err;
  }

  const parsed = toml.parse(raw) as unknown;
  if (!isRecord(parsed)) return DEFAULT_CONFIG;

  const project = isRecord(parsed.project) ? parsed.project : {};
  const profile = isRecord(parsed.profile) ? parsed.profile : {};
  const tags = isRecord(parsed.tags) ? parsed.tags : {};
  const links = isRecord(parsed.links) ? parsed.links : {};
  const assets = isRecord(parsed.assets) ? parsed.assets : {};

  const patterns = [
    ...readStringArray(project.include_globs, DEFAULT_CONFIG.project.include_globs),
    ...readStringArray(project.exclude_globs, DEFAULT_CONFIG.project.exclude_globs),
  ];
  if (
    patterns.length > 128 ||
    patterns.some(
      (p) =>
        !p ||
        p.length > 500 ||
        p.startsWith("/") ||
        p.split("/").includes("..") ||
        p.includes("\\") ||
        p.includes(":"),
    )
  )
    throw Error("보관함 하위의 상대 글로브만 지정해 주세요.");
  if (profile.name && profile.name !== "obsidian") throw Error("지원하는 프로필은 obsidian입니다.");
  return {
    project: {
      include_globs: readStringArray(project.include_globs, DEFAULT_CONFIG.project.include_globs),
      exclude_globs: readStringArray(project.exclude_globs, DEFAULT_CONFIG.project.exclude_globs),
    },
    profile: {
      name: readString(profile.name, DEFAULT_CONFIG.profile.name),
    },
    tags: {
      canonical: "frontmatter",
      style: "kebab",
      case: "lower",
      aliases: readStringRecord(tags.aliases, DEFAULT_CONFIG.tags.aliases),
    },
    links: {
      canonical: "wiki",
      validate_anchors:
        typeof links.validate_anchors === "boolean"
          ? links.validate_anchors
          : DEFAULT_CONFIG.links.validate_anchors,
      autofix_broken:
        typeof links.autofix_broken === "boolean" ? links.autofix_broken : DEFAULT_CONFIG.links.autofix_broken,
    },
    assets: {
      assets_dir: safeRelative(
        readString(assets.assets_dir, DEFAULT_CONFIG.assets.assets_dir).replace(/\/+$/, ""),
      ),
    },
  };
}
