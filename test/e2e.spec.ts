import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { history, readReceipt } from "../src/core/transaction.js";
import { inspect } from "node:util";

import { describe, it, expect } from "vitest";

import { stableJsonStringify } from "../src/shared/stable.js";

async function copyDir(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  await fs.cp(src, dest, { recursive: true, preserveTimestamps: true });
}

async function listFilesRecursive(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(rel: string) {
    const abs = path.join(dir, rel);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    for (const ent of entries) {
      const nextRel = path.join(rel, ent.name);
      if (ent.isDirectory()) await walk(nextRel);
      else out.push(nextRel.replaceAll("\\", "/"));
    }
  }
  await walk("");
  return out.sort();
}

type JsonDiff = { path: string; expected: unknown; actual: unknown };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null) return false;
  if (typeof value !== "object") return false;
  return Object.getPrototypeOf(value) === Object.prototype;
}

function findFirstJsonDiff(expected: unknown, actual: unknown, basePath = "$"): JsonDiff | null {
  if (expected === actual) return null;

  const expType = typeof expected;
  const actType = typeof actual;
  if (expType !== actType) return { path: basePath, expected, actual };

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return { path: basePath, expected, actual };
    if (expected.length !== actual.length) {
      return { path: `${basePath}.length`, expected: expected.length, actual: actual.length };
    }
    for (let i = 0; i < expected.length; i++) {
      const diff = findFirstJsonDiff(expected[i], actual[i], `${basePath}[${i}]`);
      if (diff) return diff;
    }
    return null;
  }

  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) return { path: basePath, expected, actual };
    const expKeys = Object.keys(expected).sort();
    const actKeys = Object.keys(actual).sort();
    const expKeyStr = expKeys.join(",");
    const actKeyStr = actKeys.join(",");
    if (expKeyStr !== actKeyStr) return { path: `${basePath} (keys)`, expected: expKeys, actual: actKeys };
    for (const k of expKeys) {
      const diff = findFirstJsonDiff(expected[k], actual[k], `${basePath}.${k}`);
      if (diff) return diff;
    }
    return null;
  }

  return { path: basePath, expected, actual };
}

async function expectJsonDeepEqual(actualPath: string, expectedPath: string): Promise<void> {
  const [actualRaw, expectedRaw] = await Promise.all([
    fs.readFile(actualPath, "utf8"),
    fs.readFile(expectedPath, "utf8"),
  ]);
  const actual = JSON.parse(actualRaw) as unknown;
  const expected = JSON.parse(expectedRaw) as unknown;
  const diff = findFirstJsonDiff(expected, actual);
  if (diff) {
    const message =
      `JSON mismatch: ${path.relative(process.cwd(), actualPath)}\n` +
      `at ${diff.path}\n` +
      `expected: ${inspect(diff.expected, { depth: 6 })}\n` +
      `actual:   ${inspect(diff.actual, { depth: 6 })}\n` +
      `--- expected (stable) ---\n${stableJsonStringify(expected, 2)}` +
      `--- actual (stable) ---\n${stableJsonStringify(actual, 2)}`;
    throw new Error(message);
  }
}

function firstByteDiffIndex(expected: Buffer, actual: Buffer): number {
  const len = Math.min(expected.length, actual.length);
  for (let i = 0; i < len; i++) if (expected[i] !== actual[i]) return i;
  if (expected.length !== actual.length) return len;
  return -1;
}

function hexSnippet(bytes: Buffer, idx: number, radius = 16): string {
  const start = Math.max(0, idx - radius);
  const end = Math.min(bytes.length, idx + radius);
  return bytes.subarray(start, end).toString("hex");
}

async function expectDirsEqual(actualDir: string, expectedDir: string): Promise<void> {
  const actualFiles = await listFilesRecursive(actualDir);
  const expectedFiles = await listFilesRecursive(expectedDir);
  const missing = expectedFiles.filter((f) => !actualFiles.includes(f));
  const extra = actualFiles.filter((f) => !expectedFiles.includes(f));
  if (missing.length || extra.length) {
    throw new Error(
      `Directory file-set mismatch\n` +
        `missing:\n${missing.map((f) => `  - ${f}`).join("\n") || "  (none)"}\n` +
        `extra:\n${extra.map((f) => `  - ${f}`).join("\n") || "  (none)"}\n`,
    );
  }
  for (const rel of expectedFiles) {
    const [exp, act] = await Promise.all([
      fs.readFile(path.join(expectedDir, rel)),
      fs.readFile(path.join(actualDir, rel)),
    ]);
    if (!act.equals(exp)) {
      const idx = firstByteDiffIndex(exp, act);
      throw new Error(
        `File content mismatch: ${rel}\n` +
          `first differing byte: ${idx}\n` +
          `expected[${idx}]=${exp[idx]} actual[${idx}]=${act[idx]}\n` +
          `expected(hex): ${hexSnippet(exp, idx)}\n` +
          `actual(hex):   ${hexSnippet(act, idx)}\n`,
      );
    }
  }
}

type RunResult = { code: number; stdout: string; stderr: string };

async function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
): Promise<RunResult> {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout?.on("data", (d: Buffer) => stdoutChunks.push(d));
    child.stderr?.on("data", (d: Buffer) => stderrChunks.push(d));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code: code ?? 0,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}

async function ensureBuilt(cwd: string): Promise<void> {
  const tscJs = path.join(cwd, "node_modules", "typescript", "bin", "tsc");
  const result = await runProcess(process.execPath, [tscJs, "-p", "tsconfig.json"], { cwd });
  if (result.code !== 0) {
    throw new Error(`tsc failed (${result.code})\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  }
}

async function runNotes(distCliAbsPath: string, cwd: string, args: string[]): Promise<void> {
  const result = await runProcess(process.execPath, [distCliAbsPath, ...args], { cwd });
  if (result.code !== 0) {
    throw new Error(
      `notes ${args.join(" ")} failed (${result.code})\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }
}

describe("e2e", () => {
  it("e2e: scan -> lint -> plan -> apply -> index (golden)", async () => {
    const cwd = process.cwd();
    await ensureBuilt(cwd);

    const vaultArg = "tmp/vault_run";
    const work = await fs.mkdtemp(path.join(tmpdir(), "maedeup-e2e-"));
    try {
      const vaultAbsPath = path.join(work, vaultArg);
      await copyDir(path.resolve("fixtures/vault_small"), vaultAbsPath);

      const distCliAbsPath = path.join(cwd, "dist", "cli", "main.js");

      await runNotes(distCliAbsPath, work, ["scan", "--vault", vaultArg]);
      await runNotes(distCliAbsPath, work, ["lint", "--vault", vaultArg]);
      await runNotes(distCliAbsPath, work, ["plan", "--vault", vaultArg]);
      await runNotes(distCliAbsPath, work, ["apply", "--vault", vaultArg]);
      await runNotes(distCliAbsPath, work, ["index", "--vault", vaultArg]);

      await expectJsonDeepEqual(
        path.join(vaultAbsPath, ".notes", "issues.json"),
        path.resolve("expected/issues.json"),
      );
      await expectJsonDeepEqual(
        path.join(vaultAbsPath, ".notes", "plan.json"),
        path.resolve("expected/plan.json"),
      );

      // Time-stamped receipts are verified separately from byte-for-byte snapshots.
      const receipts = await history(vaultAbsPath);
      const golden = JSON.parse(await fs.readFile("expected/plan.json", "utf8"));
      expect(receipts).toHaveLength(1);
      expect(receipts[0]).toMatchObject({
        state: "applied",
        planId: golden.planId,
        count: golden.summary.filesToEdit,
      });
      const receipt = await readReceipt(vaultAbsPath, golden.planId);
      expect(receipt.files.map((f) => f.file)).toEqual(
        [...new Set(golden.operations.map((op: { filePath: string }) => op.filePath))].sort(),
      );
      await fs.unlink(path.join(vaultAbsPath, ".notes", "history", golden.planId + ".json"));
      await expectDirsEqual(vaultAbsPath, path.resolve("expected/vault_small_after"));
    } finally {
      await fs.rm(work, { recursive: true });
    }
  });
});
