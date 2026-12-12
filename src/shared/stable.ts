export function compareString(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function stableSortBy<T>(items: T[], keyFn: (item: T) => string): T[] {
  return [...items].sort((a, b) => compareString(keyFn(a), keyFn(b)));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null) return false;
  if (typeof value !== "object") return false;
  return Object.getPrototypeOf(value) === Object.prototype;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (isPlainObject(value)) {
    const entries = Object.entries(value).sort(([a], [b]) => compareString(a, b));
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of entries) out[k] = sortKeysDeep(v);
    return out;
  }
  return value;
}

export function stableJsonStringify(value: unknown, indent = 2): string {
  return `${JSON.stringify(sortKeysDeep(value), null, indent)}\n`;
}
