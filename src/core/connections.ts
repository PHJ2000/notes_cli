import type { GraphIndex } from "../shared/types.js";

export interface Neighbours {
  to: string[];
  from: string[];
}

export function connections(graph: GraphIndex) {
  const links = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const { from, to } of graph.edges) {
    if (!links.has(from)) links.set(from, new Set());
    if (!reverse.has(to)) reverse.set(to, new Set());
    links.get(from)!.add(to);
    reverse.get(to)!.add(from);
  }
  return new Map(
    graph.nodes.map(({ path }) => [
      path,
      {
        from: [...(reverse.get(path) ?? [])],
        to: [...(links.get(path) ?? [])],
      },
    ]),
  );
}

// This function is also embedded in the offline report. Retain one BFS tree
// while the reader changes destinations, never all pairs of paths.
export function pathsFrom(notes: ReadonlyMap<string, Neighbours>, start: string, bothWays: boolean) {
  if (!notes.has(start)) throw Error("출발 노트의 보관함 기준 경로와 .md 확장자를 확인하세요.");
  const via = new Map<string, string>();
  via.set(start, start);
  const queue = [start];
  const visit = (from: string, next: string[]) => {
    for (const path of next) {
      if (via.has(path) || !notes.has(path)) continue;
      via.set(path, from);
      queue.push(path);
    }
  };
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i];
    const note = notes.get(path)!;
    visit(path, note.to);
    if (bothWays) visit(path, note.from);
  }
  return (end: string): string[] => {
    if (!notes.has(end)) throw Error("도착 노트의 보관함 기준 경로와 .md 확장자를 확인하세요.");
    if (!via.has(end)) return [];
    const result = [end];
    while (end !== start) {
      end = via.get(end)!;
      result.push(end);
    }
    return result.reverse();
  };
}
