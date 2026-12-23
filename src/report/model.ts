import type { Snapshot, Finding, Card } from "./data.js";

export type Tag = { tag: string; paths: string[] };
export type Row = Tag | Card | Finding;
export type View = "notes" | "issues" | "tags";

type Filters = {
  view: View;
  chosen: ReadonlySet<string>;
  focusPath: string;
  query: string;
  type: string;
  key: string;
};

// page.ts embeds these functions in the standalone HTML. They must not
// reference imported values or state outside their own scope.
export function createReportIndex(data: Snapshot) {
  const notes = new Map(data.notes.map((note) => [note.path, note]));
  const allTags = new Map<string, Tag>();
  const repairs = new Map<string, Finding[]>();
  const problems = new Map<string, Finding[]>();
  for (const n of data.notes)
    for (const tag of n.tags) {
      if (!allTags.has(tag)) allTags.set(tag, { tag, paths: [] });
      allTags.get(tag)!.paths.push(n.path);
    }
  for (const issue of data.items) {
    if (!problems.has(issue.path)) problems.set(issue.path, []);
    problems.get(issue.path)!.push(issue);
    if (issue.repair) {
      if (!repairs.has(issue.path)) repairs.set(issue.path, []);
      repairs.get(issue.path)!.push(issue);
    }
  }
  const tags = [...allTags.values()].sort(
    (a, b) => b.paths.length - a.paths.length || a.tag.localeCompare(b.tag, "ko"),
  );
  const ordered = [...data.notes].sort((a, b) => b.to.length + b.from.length - a.to.length - a.from.length);
  const folders = [
    ...new Set(data.notes.map((n) => (n.path.includes("/") ? n.path.split("/")[0]! : "[최상위]"))),
  ].sort();
  const reduce = (s: string) => s.normalize("NFC").toLocaleLowerCase();
  const cache = new WeakMap<Row, string>();
  function searchable(item: Row) {
    const prior = cache.get(item);
    if (prior !== undefined) return prior;
    let tokens: string[];
    if ("tag" in item) tokens = [item.tag, ...item.paths];
    else if ("rule" in item) {
      const note = notes.get(item.path);
      tokens = [
        item.path,
        item.label,
        item.before,
        item.after,
        item.info,
        item.rule,
        ...item.candidates,
        note?.title ?? "",
        ...(note?.tags ?? []),
      ];
    } else tokens = [item.title, item.path, ...item.tags];
    const text = reduce(tokens.join(" "));
    cache.set(item, text);
    return text;
  }

  function filtered({ view, chosen, focusPath, query, type, key }: Filters) {
    const terms = reduce(query).trim().split(/\s+/).filter(Boolean);
    const pool: Row[] = view === "issues" ? data.items : view === "notes" ? ordered : tags;
    return pool.filter((item) => {
      if ("tag" in item) {
        if (type === "single" && item.paths.length !== 1) return false;
        if (type === "many" && item.paths.length < 2) return false;
      } else if (type === "chosen" && !chosen.has(item.path)) {
        return false;
      } else if ("rule" in item) {
        if (focusPath && item.path !== focusPath) return false;
        if (key !== "all" && !item.rule.startsWith(key + "-")) return false;
        if (type === "repair" && !item.repair) return false;
        if (type === "link" && !item.menu) return false;
        if (type === "manual" && item.repair) return false;
        if (type === "error" && item.level !== "error") return false;
      } else {
        const connected = item.from.length + item.to.length > 0;
        const folder = item.path.includes("/") ? item.path.split("/")[0] : "[최상위]";
        if (key !== "all" && folders[Number(key.slice(1))] !== folder) return false;
        if (type === "solo" && connected) return false;
        if (type === "some" && !connected) return false;
        if (type === "repair" && !repairs.has(item.path)) return false;
      }
      if (!terms.length) return true;
      const text = searchable(item);
      return terms.every((term) => text.includes(term));
    });
  }

  return { notes, allTags, repairs, problems, tags, folders, filtered };
}

export function reportCsv(view: View, visible: Row[], chosen: ReadonlySet<string>) {
  const clean = (s: string | number | null) => {
    const text = String(s ?? "");
    return (
      '"' +
      (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\r\n\t]/.test(text) ? "'" : "") +
      text.replaceAll('"', '""') +
      '"'
    );
  };

  const rows: (string | number | null)[][] = [
    view === "issues"
      ? ["경로", "줄", "규칙", "항목", "조치", "선택"]
      : view === "notes"
        ? ["경로", "이름", "들어옴", "나감", "태그"]
        : ["태그", "노트 수"],
  ];
  for (const item of visible) {
    if ("tag" in item) rows.push([item.tag, item.paths.length]);
    else if ("rule" in item)
      rows.push([
        item.path,
        item.line,
        item.rule,
        item.label,
        item.repair ? "수정 후보" : "직접 확인",
        item.repair && chosen.has(item.path) ? "선택" : "",
      ]);
    else rows.push([item.path, item.title, item.from.length, item.to.length, item.tags.join(", ")]);
  }
  return "\ufeff" + rows.map((row) => row.map(clean).join(",")).join("\r\n") + "\r\n";
}
