import * as util from "node:util";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, writeFile, cp, readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import AxeBuilder from "@axe-core/playwright";

const engine = process.env.ENGINE ?? "chromium";
const browser = await { chromium, firefox, webkit }[engine].launch({
  channel: engine === "chromium" ? process.env.PLAYWRIGHT_CHANNEL : undefined,
});
const work = await mkdtemp(join(tmpdir(), "maedeup-web-"));
const bin = join(work, "notes.mjs");
const vault = join(work, "기록과 연결");
const html = join(work, "review.html");
function run(...cmd) {
  return JSON.parse(
    execFileSync(process.execPath, [bin, ...cmd, "--vault", vault, "--format", "json"], {
      encoding: "utf8",
      cwd: work,
    }),
  );
}
const errors = [];
let chosenLinks;
async function download(p, id) {
  const [dl] = await Promise.all([p.waitForEvent("download"), p.locator("#" + id).click()]);
  return readFile(await dl.path(), "utf8");
}
const widths = [320, 360, 390, 660, 760, 860, 1024, 1376, 1920];
async function shots(width, comparison) {
  const context = await browser.newContext({ viewport: { width, height: 837 }, locale: "ko-KR" });
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push("request " + r.url());
  });
  const check = async () => {
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.equal(await p.locator("img").count(), 0);
    if (engine === "chromium" && process.env.AXE === "yes" && [390, 1376].includes(width)) {
      const report = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      assert.deepEqual(
        report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        [],
      );
    }
  };
  try {
    if (comparison) {
      await p.goto(pathToFileURL(comparison).href);
      await p.locator("details").first().waitFor();
      await check();
      assert.equal(await p.locator("summary bdi").textContent(), "Concepts/Machine Learning.md");
      if (typeof util.diff === "function")
        assert((await p.locator(".changed.live").allTextContents()).join("").includes("</script><img"));
      await p.locator("#view").selectOption("original");
      assert.equal(await p.locator("details").count(), 0);
      await p.locator("#view").selectOption("edited");
      await p.locator("#search").fill("machine learning");
      assert.equal(await p.locator("details").count(), 1);
      await p.locator("#search").fill("no-match-123");
      assert.equal(await p.locator("details").count(), 0);
      console.log(engine, width, "comparison ok");
      return;
    }
    await p.goto(pathToFileURL(html).href);
    await p.locator(".row").first().waitFor();
    await check();
    await p.locator("#next").click();
    await p.locator("#prev").click();
    await p.locator("[data-goto=error]").click();
    assert.equal(await p.locator(".row").count(), 5);
    await p.locator("#routes").click();
    await p.locator("#showLinks").click();
    assert.equal(await p.locator(".row").count(), 2);
    await p.locator(".row").filter({ hasText: "Intro.md" }).first().click();
    const opt = p.locator("[data-destination]").filter({ hasText: "Guides/Intro.md" });
    await opt.click();
    assert.match(await p.locator(".destinations .new").innerText(), /\.\/Guides\/Intro\.md/);
    await check();
    await opt.click();
    assert.equal(await p.locator(".destinations .new").count(), 0);
    await opt.click();
    await p.locator(".row").filter({ hasText: "Embeds.md" }).click();
    await opt.click();
    await p.locator("[data-routes]").click();
    assert.equal(await p.locator("[data-forget]").count(), 2);
    await p.locator("[data-forget]").last().click();
    await check();
    const links = await download(p, "saveLinks");
    const parsed = JSON.parse(links);
    assert.equal(parsed.format, "maedeup-links/1");
    assert.equal(parsed.links.length, 1);
    assert.equal(parsed.links[0].target, "Guides/Intro.md");
    assert.equal(parsed.links[0].file, "Intro.md");
    assert.ok(!links.includes(work) && !links.includes("[["));
    if (chosenLinks) assert.equal(links, chosenLinks);
    chosenLinks = links;
    await p.locator("#close").click();
    await p.locator("[data-goto=repair]").click();
    assert.match(await p.locator(".delta pre.new").first().textContent(), /\[\[Concepts\/Vector_DB/);
    await p.locator("[data-choose]").first().click();
    await check();
    await p.locator("#basket").click();
    await p.getByText("notes restore ID --vault VAULT --copy-to DEST", { exact: true }).waitFor();
    await check();
    const raw = await download(p, "save");
    const choice = JSON.parse(raw);
    assert.equal(choice.format, "maedeup/1");
    assert.deepEqual(choice.files, ["Concepts/Machine Learning.md"]);
    await p.locator("#close").click();
    await p.locator("#bulk").click();
    assert.equal(await p.locator(".quantity").textContent(), "12");
    await p.locator("#basket").click();
    await p.locator("#clear").click();
    assert(await p.locator("#save").isDisabled());
    await p.locator("#close").click();
    await p.locator("[data-view=notes]").click();
    await p.locator("#inspector figure").waitFor();
    await check();
    const selectNote = async (file) => {
      await p.locator("#query").fill(file);
      await p.locator(".row").filter({ hasText: file }).first().click();
    };
    await selectNote("Guides/Intro.md");
    await p.locator("[data-trail=start]").click();
    await selectNote("Concepts/Machine Learning.md");
    const trail = p.locator(".trail");
    assert.match(await trail.innerText(), /링크 2개/);
    assert.equal(await trail.locator("ol li").count(), 3);
    await check();
    await p.locator("[data-trail=start]").click();
    await selectNote("Guides/Intro.md");
    assert.match(await trail.innerText(), /경로가 없어요/);
    await p.locator("[data-trail=both]").click();
    assert.match(await trail.innerText(), /역방향/);
    await check();
    await trail.locator("ol [data-jump]").last().click();
    assert.match(await trail.innerText(), /링크 1개/);
    await p.locator("[data-trail=clear]").click();
    assert.equal(await trail.locator("ol").count(), 0);
    await p.locator("#query").fill("안전한 시험");
    assert.equal(await p.locator(".row").count(), 1);
    assert.match(await p.locator(".row").innerText(), /<img/);
    const csv = await download(p, "csv");
    assert.match(csv, /"'=sample\.md"/);
    await p.locator("[data-view=tags]").click();
    await check();
    await p.locator("#query").fill("machine-learning");
    await p.locator(".row").first().click();
    await p.locator("[data-jump]").first().click();
    assert.equal(await p.locator("[data-view=notes]").getAttribute("aria-pressed"), "true");
    await p.locator("[data-goto=solo]").click();
    await p.locator("#query").fill("no-match-123");
    assert.equal(await p.locator(".row").count(), 0);
    assert(await p.locator("#csv").isDisabled());
    console.log(engine, width, "ok");
    return raw;
  } finally {
    await context.close();
  }
}
try {
  await cp(resolve("release/notes.mjs"), bin);
  await cp("fixtures/vault_small", vault, { recursive: true });
  await writeFile(
    join(vault, "=sample.md"),
    '# 안전한 시험 </script><img alt="글자">\n\n기록 내용은 복제하지 않기\n',
  );
  const initial = await readdir(vault);
  const start = "Guides/Intro.md";
  const end = "Concepts/Machine Learning.md";
  const route = [start, "Guides/Project Alpha.md", end];
  assert.deepEqual(run("path", start, end).path, route);
  assert.equal(run("path", end, start).hops, null);
  assert.deepEqual(run("path", end, start, "--both-ways").path, route.toReversed());
  assert.deepEqual(await readdir(vault), initial);
  const report = run("review", "--out", html);
  assert.deepEqual(await readdir(vault), initial);
  const text = await readFile(html, "utf8");
  assert(!text.includes(work) && !text.includes("기록 내용은 복제하지 않기"));
  let value;
  for (const width of widths) {
    const choice = await shots(width);
    if (value) assert.equal(value, choice);
    value = choice;
  }
  const selection = join(work, "maedeup.json");
  await writeFile(selection, value);
  assert.equal(report.planId, run("plan").planId);
  const path = join(vault, "Concepts", "Machine Learning.md");
  const before = await readFile(path);
  const second = join(vault, "Guides", "Project Alpha.md");
  const untouched = await readFile(second);
  const preview = run("apply", "--selection", selection, "--dry-run");
  assert.deepEqual(await readFile(path), before);
  const apply = run("apply", "--selection", selection);
  assert.deepEqual(apply.files, preview.files);
  assert.deepEqual(apply.files, ["Concepts/Machine Learning.md"]);
  assert.notDeepEqual(await readFile(path), before);
  assert.deepEqual(await readFile(second), untouched);
  const inspection = run("restore", apply.planId, "--inspect");
  assert.equal(inspection.canRestore, true);
  assert.equal(inspection.pending, 1);
  const applied = await readFile(path);
  const comparison = join(work, "compare.html");
  const edited = Buffer.concat([
    applied,
    Buffer.from('\n덧붙인 내용 </script><img src="https://example.invalid/probe">\n'),
  ]);
  await writeFile(path, edited);
  const noteChanges = run("restore", apply.planId, "--compare", comparison, "--file", apply.files[0]);
  assert.equal(noteChanges.edited, 1);
  assert.equal(noteChanges.count, 1);
  assert.deepEqual(await readFile(path), edited);
  for (const width of widths) await shots(width, comparison);
  await writeFile(path, applied);
  const previewCopy = run("restore", apply.planId, "--copy-to", work);
  assert.equal(previewCopy.directory, null);
  const copy = run("restore", apply.planId, "--copy-to", work, "--file", apply.files[0], "--write");
  assert.deepEqual(await readFile(join(copy.directory, apply.files[0])), before);
  assert.notDeepEqual(await readFile(path), before);
  assert.equal(run("history").items[0].state, "applied");
  const restore = run("restore", apply.planId, "--write");
  assert.equal(restore.count, 1);
  assert.deepEqual(await readFile(path), before);
  const list = join(work, "maedeup-links.json");
  const intro = join(vault, "Intro.md");
  const original = await readFile(intro, "utf8");
  await writeFile(list, chosenLinks);
  const linkPreview = run("relink", "--selection", list);
  assert.equal(linkPreview.preview, true);
  assert.equal(await readFile(intro, "utf8"), original);
  const result = run("relink", "--selection", list, "--write");
  assert.equal(result.planId, linkPreview.planId);
  assert.equal(await readFile(intro, "utf8"), original.replace("[[Intro]]", "[[./Guides/Intro.md]]"));
  assert.equal(run("restore", result.planId, "--write").count, 1);
  assert.equal(await readFile(intro, "utf8"), original);
  console.log(engine, "selected link → preview → write → restore verified");
  assert.deepEqual(errors, []);
  console.log(
    engine,
    "report → selection → dry-run → apply → inspect → edit → compare → original copy → restore verified",
  );
} finally {
  await browser.close();
  await rm(work, { recursive: true });
}
