import { build } from "esbuild";
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
const read = (file) => readFile(file, "utf8");
const lock = JSON.parse(await read("package-lock.json"));
const pieces = [];
for (const [folder, meta] of Object.entries(lock.packages)) {
  if (!folder || meta.dev) continue;
  pieces.push(
    folder.slice("node_modules/".length) +
      " " +
      meta.version +
      "\n\n" +
      (await read(folder + "/LICENSE")).trim(),
  );
}
const notices = pieces.join("\n\n---\n\n") + "\n";
const bundle = await build({
  entryPoints: ["src/cli/main.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22.12",
  charset: "utf8",
  banner: {
    js: '#!/usr/bin/env node\nimport {createRequire as __factory} from "node:module"; const require = __factory(import.meta.url);',
  },
  footer: { js: "/*\n" + notices.replaceAll("*/", "* /") + "*/" },
  write: false,
  legalComments: "inline",
  metafile: true,
});
for (const imp of Object.values(bundle.metafile.outputs).flatMap((v) => v.imports)) {
  if (imp.external) assert(!imp.path.startsWith(".") && !imp.path.includes("node_modules"));
}
const cli = bundle.outputFiles[0].contents;
await mkdir("release", { recursive: true });
await writeFile("release/notes.mjs", cli);
await chmod("release/notes.mjs", 0o755);
await writeFile("release/NOTICES.txt", notices);
console.log(
  "notes.mjs · " +
    Math.ceil(cli.length / 1024) +
    " KiB · SHA-256 " +
    createHash("sha256").update(cli).digest("hex"),
);
