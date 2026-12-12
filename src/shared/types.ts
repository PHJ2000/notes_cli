export type Span = { start: number; end: number }; // UTF-8 byte offsets into BOM-stripped bytes, half-open [start,end)

export type Patch = { span: Span; replacement: string };

export type Encoding = "utf8" | "utf8-bom";

export type Eol = "LF" | "CRLF";

export type NoteMeta = {
  path: string; // vault-relative, posix
  absPath: string; // best-effort (may be absolute or root-relative, deterministic for tests)
  mtimeMs: number;
  size: number;
  encoding: Encoding;
  eol: Eol;
  hasFinalNewline: boolean;
  contentHash: string; // sha256 of BOM-stripped bytes
};

export type NotesConfig = {
  project: {
    include_globs: string[];
    exclude_globs: string[];
  };
  profile: {
    name: "obsidian" | string;
  };
  tags: {
    canonical: "frontmatter";
    style: "kebab";
    case: "lower";
    aliases: Record<string, string>;
  };
  links: {
    canonical: "wiki";
    validate_anchors: boolean;
    autofix_broken: boolean;
  };
  assets: {
    assets_dir: string;
  };
};

export type Heading = { level: number; text: string; anchor: string; span?: Span };

export type TagOccur = { raw: string; normalized: string; usedAlias: boolean; span: Span };

export type LinkType = "wiki" | "md" | "image" | "autolink" | "ref";

export type ResolveCandidate = { noteId: string; path: string; title: string; score: number };

export type ResolveResult =
  | { status: "ok"; noteId: string; path: string; anchor?: string | null }
  | { status: "external"; url: string }
  | { status: "ambiguous"; candidates: ResolveCandidate[] }
  | { status: "broken"; reason: "missing_note" | "missing_anchor"; candidates: unknown[] }
  | { status: "ignored" };

export type Link = {
  type: LinkType;
  raw: string;
  targetRaw: string;
  anchorRaw?: string | null;
  aliasText?: string | null;
  embed?: boolean;
  span: Span;
  resolved?: ResolveResult;
};

export type AttachmentRef = { path: string; exists: boolean; kind: "image" | "file"; span: Span };

export type FrontmatterInfo = {
  exists: boolean;
  rawSpan?: Span; // YAML content span (excluding delimiter lines)
  rawText?: string;
  invalid?: boolean;
  data?: unknown;
};

export type ParsedNote = {
  id: string;
  meta: NoteMeta;
  title: string;
  frontmatter: FrontmatterInfo;
  headings: Heading[];
  inlineTags: TagOccur[];
  links: Link[];
  attachments: AttachmentRef[];
};

export type IssueSeverity = "info" | "warn" | "error";

export type IssueFix = {
  canAutoFix: boolean;
  risk: "low" | "medium" | "high";
  action: "replace_span" | "edit_frontmatter" | "none";
  preview?: { before: string; after: string };
};

export type Issue = {
  ruleId: string;
  severity: IssueSeverity;
  noteId: string;
  path: string;
  message: string;
  span?: Span;
  data?: unknown;
  fix?: IssueFix;
};

export type Plan = {
  planId: string;
  profile: "obsidian";
  root: string;
  operations: Operation[];
  summary: { filesToEdit: number; totalPatches: number; riskCounts: Record<string, number> };
};

export type Operation = {
  opId: string;
  type: "edit_text";
  filePath: string;
  precondition: { contentHash: string };
  patches: Patch[];
  risk: "low" | "medium" | "high";
  reason: { ruleId: string; issueRef: string };
};

export type ApplyResult = {
  filesChanged: number;
  patchesApplied: number;
  backupsWritten: number;
};

export type RunInfo = {
  version: "0.1";
  profile: "obsidian";
  root: string;
  command: "init" | "scan" | "lint" | "plan" | "apply" | "index";
};

export type IndexFile = { run: RunInfo; notes: ParsedNote[] };

export type IssuesFileSummary = {
  bySeverity: Record<IssueSeverity, number>;
  total: number;
};

export type IssuesFile = { run: RunInfo; summary: IssuesFileSummary; issues: Issue[] };

export type GraphIndex = {
  run: RunInfo;
  nodes: { id: string; path: string; title: string }[];
  edges: { from: string; to: string; type: string }[];
  broken: { from: string; raw: string; reason: string; targetRaw: string }[];
  ambiguous: { from: string; raw: string; targetRaw: string; candidates: ResolveCandidate[] }[];
};

export type TagsIndex = {
  run: RunInfo;
  tags: { tag: string; notes: string[] }[];
};
