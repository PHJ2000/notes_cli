export function toPosixPath(p: string): string {
  return p.replaceAll("\\", "/");
}

export function assetDirectory(value: string): string {
  return toPosixPath(value).replaceAll(/\/+$/g, "");
}
