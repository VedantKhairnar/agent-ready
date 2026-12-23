import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { tempDir } from "./helpers.js";

const run = promisify(execFile);
const cli = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  run(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { env: { ...process.env, ...env } });

test("run -> report -> diff through the CLI", async () => {
  const dir = await tempDir();
  const a = path.join(dir, "a");
  const b = path.join(dir, "b");

  const r1 = await cli(["run", "examples/tasks", "--runs", "2", "--agent", "mock", "--out", a]);
  assert.match(r1.stdout, /Readiness score: 57.1/);

  const rep = await cli(["report", a]);
  assert.match(rep.stdout, /register-webhook/);
  const html = await readFile(path.join(a, "report.html"), "utf8");
  assert.ok(html.includes("Agent-Ready report"));

  await cli(["run", "examples/tasks", "--runs", "2", "--out", b]);
  const d = await cli(["diff", a, b, "--fail-on-regression"]);
  assert.match(d.stdout, /No regressions/);
});

test("diff exits 1 on regression with --fail-on-regression", async () => {
  const dir = await tempDir();
  const good = path.join(dir, "good");
  const bad = path.join(dir, "bad");
  await cli(["run", "examples/tasks/notes-basics.json", "--runs", "1", "--out", good]);
  // a tighter step budget makes the same agent fail
  const tight = path.join(dir, "tight.json");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    tight,
    JSON.stringify({
      name: "acme-basics",
      docs: [path.resolve("examples/sample-docs")],
      tasks: [{ id: "list-notes", task: "List the 10 most recent notes using bearer-token authentication.", checks: { must_contain: ["limit=10"], max_steps: 1 } }],
    }),
  );
  await cli(["run", tight, "--runs", "1", "--out", bad]);
  await assert.rejects(cli(["diff", good, bad, "--fail-on-regression"]), (e: { code?: number; stdout?: string }) => {
    assert.equal(e.code, 1);
    assert.match(e.stdout ?? "", /regressed/);
    return true;
  });
});

test("anthropic agent without a key exits with a clean error", async () => {
  await assert.rejects(
    cli(["run", "examples/tasks", "--agent", "anthropic", "--out", path.join(await tempDir(), "o")], { ANTHROPIC_API_KEY: "" }),
    (e: { code?: number; stderr?: string }) => {
      assert.equal(e.code, 2);
      assert.match(e.stderr ?? "", /ANTHROPIC_API_KEY is not set/);
      return true;
    },
  );
});

test("--help and --version work", async () => {
  assert.match((await cli(["--help"])).stdout, /Usage:/);
  assert.match((await cli(["--version"])).stdout, /^\d+\.\d+\.\d+/);
});
