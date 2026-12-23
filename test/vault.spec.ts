import { it, expect, afterEach } from "vitest";
import { join } from "node:path";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { loadConfig } from "../src/core/config.js";
import { scanVault } from "../src/core/scanner.js";
import { lintVault } from "../src/core/linter.js";
import { buildPlan } from "../src/core/planner.js";
import { applyPlan } from "../src/core/applier.js";
import { applyPatchesToBytes } from "../src/core/span.js";
import { ensureNotesDir } from "../src/core/fsutil.js";
import { readBytes } from "../src/core/vault.js";
import { buildGraphIndex } from "../src/core/indexer.js";
const roots: string[] = [];
async function make(files: Record<string, string>) {
  const root = await fs.mkdtemp(join(tmpdir(), "maedeup-"));
  roots.push(root);
  for (const [p, text] of Object.entries(files)) {
    const file = join(root, p);
    await fs.mkdir(join(file, ".."), { recursive: true });
    await fs.writeFile(file, text);
  }
  return root;
}
afterEach(async () => {
  for (const dir of roots.splice(0)) await fs.rm(dir, { recursive: true });
});
async function inspect(root: string) {
  const config = await loadConfig(root);
  const { notes } = await scanVault(root, config, { rootForOutput: "demo" });
  const issues = await lintVault(root, "demo", notes, config);
  return { notes, issues: issues.issues, plan: buildPlan("demo", notes, issues) };
}

it("separates embedded files from notes and reports missing references once", async () => {
  const root = await make({
    "A.md": "![[Assets/p.png]] ![[none.jpg]] ![link](https://example.org/x.png)\n[[Missing]]",
    "Assets/p.png": "photo",
  });
  const { notes, issues } = await inspect(root);
  expect(notes[0].attachments.map((a) => a.exists)).toEqual([true, false]);
  expect(issues.map((i) => i.ruleId)).toEqual(["AST-001", "LNK-010"]);
});
it("색인과 진단에서 위키와 마크다운 노트 링크를 같은 기준으로 선별한다", async () => {
  const root = await make({
    "시작.md": "[[산]] [길](없음.md) ![[사진.jpg]] [웹](https://example.org) ![[기록]]",
    "기록.md": "# 달\n",
    "북/산.md": "# 정상\n",
    "남/산.md": "# 능선\n",
  });
  const { notes, issues } = await inspect(root);
  const graph = buildGraphIndex("demo", notes);
  expect(graph.edges).toEqual([{ from: "시작.md", to: "기록.md", type: "embed" }]);
  expect(graph.broken.map((item) => item.raw)).toEqual(["[길](없음.md)"]);
  expect(graph.ambiguous.map((item) => item.raw)).toEqual(["[[산]]"]);
  expect(issues.map((issue) => issue.ruleId)).toEqual(["AST-001", "LNK-010", "LNK-040"]);
});
it("decodes local Markdown paths, note-relative assets and self anchor links", async () => {
  const root = await make({
    "가/한 글.md": "# 첫 장\n[[#첫 장]]\n[첫 장](#첫%20장)\n![](../Assets/p.jpg)",
    "다/링크.md": "[연결](../가/한%20글.md#첫%20장)\n[없음](../가/한%20글.md#없는)",
    "Assets/p.jpg": "image",
  });
  const { notes, issues } = await inspect(root);
  expect(issues).toHaveLength(1);
  expect(issues[0].data).toMatchObject({ reason: "missing_anchor" });
  expect(notes[0].attachments[0].exists).toBe(true);
  expect(buildGraphIndex(".", notes).edges).toHaveLength(3);
});
it.each([
  "---\ntags: [bad]\n#Something",
  "---\ntags: [\n---\n#Something",
  "---\ntag: [one]\ntags: [two]\n---\n#Something",
  "---\ntags: scalar\n---\n#Something",
  "---\nlabels: &group [a]\ntags: *group\n---\n#Something",
  "---\ntags: [true, false]\n---\n#Something",
  '---\ntags: ["one, two"]\n---\n#Something',
])("does not modify invalid, unclosed or complex metadata %#", async (text) => {
  const { plan, issues } = await inspect(await make({ "A.md": text }));
  expect(plan.operations).toEqual([]);
  expect(issues[0]?.ruleId).toBe("FM-001");
});
it("targets only top-level keys, preserves comments and quotes; remains idempotent", async () => {
  const root = await make({
    "A.md": '---\nproject:\n  tag: [PRIVATE]\ntags: ["Upper_Case"] # keep\n---\n#TRUE #Extra\n',
  });
  const { plan } = await inspect(root);
  await applyPlan(root, plan);
  expect(await fs.readFile(join(root, "A.md"), "utf8")).toBe(
    '---\nproject:\n  tag: [PRIVATE]\ntags: ["upper-case", extra, "true"] # keep\n---\n#true #extra\n',
  );
  expect((await inspect(root)).plan.operations).toEqual([]);
});
it("supports comments, code blocks closed with a longer marker and escaped tags", async () => {
  const root = await make({
    "A.md":
      "<!-- #Gone [[Hidden]] -->\n%% #Hide %%\n```js\n#NO\n````\n#Yes \\#Escaped #234 https://example.org/docs#Ignore\n",
  });
  const { notes } = await inspect(root);
  expect(notes[0].links).toEqual([]);
  expect(notes[0].inlineTags.map((t) => t.raw)).toEqual(["Yes"]);
});
it("keeps the original data of quoted tags and uses byte offsets after emoji", async () => {
  const text = "---\ntitle: 🍎\ntags:\n  - '한글_Tag'  # 메모\n---\n🍎 #새_태그\n";
  const root = await make({ "A.md": text });
  const { plan } = await inspect(root);
  const result = applyPatchesToBytes(
    Buffer.from(text),
    plan.operations.flatMap((o) => o.patches),
  );
  expect(result.toString()).toEqual(
    "---\ntitle: 🍎\ntags:\n  - 새-태그\n  - '한글-tag'  # 메모\n---\n🍎 #새-태그\n",
  );
});
it("does not mistake Object prototype names for aliases", async () => {
  const root = await make({ "A.md": "#constructor #toString" });
  const { notes } = await inspect(root);
  expect(notes[0].inlineTags.map((t) => t.normalized)).toEqual(["constructor", "tostring"]);
});
it("rejects traversal settings and invalid UTF-8 text", async () => {
  const root = await make({ "notes.toml": '[project]\ninclude_globs=["../**/*.md"]' });
  await expect(inspect(root)).rejects.toThrow();
  const file = join(root, "Bad.md");
  await fs.writeFile(file, Buffer.from([0xf0, 0xff, 0xff]));
  await expect(readBytes(file)).rejects.toThrow(/UTF-8/);
});
it.skipIf(process.platform === "win32")("does not follow symlinks in source or generated paths", async () => {
  const other = await make({ "A.md": "Text" });
  const root = await make({ "B.md": "[[C]]" });
  await fs.symlink(other, join(root, "linked"));
  await fs.symlink(join(other, "A.md"), join(root, "C.md"));
  await fs.symlink(other, join(root, ".notes"));
  expect((await inspect(root)).notes.map((n) => n.id)).toEqual(["B.md"]);
  await expect(ensureNotesDir(root)).rejects.toThrow();
  expect(await fs.readdir(other)).toEqual(["A.md"]);
});
it("skips quoted and indented code, style blocks and raw pre elements", async () => {
  const root = await make({
    "A.md":
      "    #Indent\n> `" +
      "``js\n> [[X]] #Code\n> ```\n<style>#Blue{color:#FFFFFF}</style>\n<pre>[[Page]] #Literal</pre>\n#Yes\n",
  });
  const { notes } = await inspect(root);
  expect(notes[0].links).toEqual([]);
  expect(notes[0].inlineTags.map((t) => t.raw)).toEqual(["Yes"]);
});
