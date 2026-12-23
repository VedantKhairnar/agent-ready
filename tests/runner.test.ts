import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { MockAgent, createBaselineMock, taskTokens } from "../src/agents/mock.js";
import { renderHtml, formatTerminal } from "../src/report.js";
import { runTaskSets } from "../src/runner.js";
import { loadRuns, summarize } from "../src/score.js";
import { loadTaskSets, parseTaskSet } from "../src/spec.js";
import { tempDir, writeFiles } from "./helpers.js";

const DOCS = {
  "docs/notes.html": "<title>Notes</title><h1>Notes</h1><pre>curl https://api.test/v2/notes -H 'Authorization: Bearer $T'</pre>",
  "docs/webhooks.html":
    "<title>Webhooks</title><h1>Webhooks</h1><pre>POST /v1/hooks</pre><pre>POST /v2/webhooks</pre>",
};

async function setup() {
  const dir = await tempDir();
  await writeFiles(dir, DOCS);
  const set = parseTaskSet(
    {
      name: "demo",
      docs: ["docs"],
      tasks: [
        { id: "list", task: "List notes with bearer auth", checks: { must_contain: ["/v2/notes", "Bearer"] } },
        {
          id: "hook",
          task: "Register a webhook",
          weight: 2,
          checks: { must_contain: ["/v2/webhooks"], must_not_contain: ["/v1/"] },
        },
      ],
    },
    path.join(dir, "set.json"),
  );
  return { dir, set };
}

test("end to end with the baseline mock: one task passes, one fails", async () => {
  const { dir, set } = await setup();
  const out = path.join(dir, "out");
  const { records, meta } = await runTaskSets([set], { runs: 3, agent: createBaselineMock(), outDir: out });
  assert.equal(records.length, 6);
  const list = records.filter((r) => r.taskId === "list");
  const hook = records.filter((r) => r.taskId === "hook");
  assert.ok(list.every((r) => r.passed), "list should pass");
  assert.ok(hook.every((r) => !r.passed), "hook should fail");
  assert.match(hook[0]!.failureReason!, /must_not_contain matched/);
  assert.equal(meta.runsPerTask, 3);

  // JSONL is written and loadable
  const raw = (await readFile(path.join(out, "runs.jsonl"), "utf8")).trim().split("\n");
  assert.equal(raw.length, 6);
  const loaded = await loadRuns(out);
  assert.equal(loaded.records.length, 6);
  assert.equal(loaded.meta?.agent, "mock");

  const s = summarize(loaded.records, loaded.meta);
  // list weight 1 (100%), hook weight 2 (0%) => 33.3
  assert.equal(s.score, 33.3);

  const html = renderHtml(s);
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes("33.3"));
  assert.ok(html.includes("must_not_contain matched"));
  assert.match(formatTerminal(s), /Readiness score: 33.3/);
});

test("scripted mock gives partial success rates", async () => {
  const { dir, set } = await setup();
  let n = 0;
  const agent = new MockAgent(() => {
    n++;
    return { finalAnswer: n % 2 ? "/v2/notes Bearer" : "nothing useful", steps: 2 };
  });
  const only = { ...set, tasks: [set.tasks[0]!] };
  const { records } = await runTaskSets([only], { runs: 4, agent, outDir: path.join(dir, "o") });
  assert.equal(summarize(records).tasks[0]!.successRate, 0.5);
});

test("agent exceptions and empty answers are recorded as failures", async () => {
  const { dir, set } = await setup();
  const only = { ...set, tasks: [set.tasks[0]!] };

  const boom = new MockAgent(() => {
    throw new Error("network down");
  });
  const a = await runTaskSets([only], { runs: 1, agent: boom, outDir: path.join(dir, "a") });
  assert.equal(a.records[0]!.passed, false);
  assert.equal(a.records[0]!.failureReason, "agent error: network down");

  const empty = new MockAgent(() => ({ finalAnswer: "  ", steps: 1 }));
  const b = await runTaskSets([only], { runs: 1, agent: empty, outDir: path.join(dir, "b") });
  assert.equal(b.records[0]!.failureReason, "no answer returned");
});

test("max_steps failures are reported", async () => {
  const { dir, set } = await setup();
  const t = { ...set.tasks[0]!, checks: { must_contain: ["Bearer"], max_steps: 2 } };
  const slow = new MockAgent(() => ({ finalAnswer: "Bearer", steps: 5 }));
  const { records } = await runTaskSets([{ ...set, tasks: [t] }], { runs: 1, agent: slow, outDir: path.join(dir, "m") });
  assert.equal(records[0]!.passed, false);
  assert.equal(records[0]!.failureReason, "exceeded max_steps (5 > 2)");
});

test("HTML report escapes agent output", async () => {
  const { dir, set } = await setup();
  const only = { ...set, tasks: [set.tasks[0]!] };
  const agent = new MockAgent(() => ({ finalAnswer: "<script>alert(1)</script>", steps: 1 }));
  const { records } = await runTaskSets([only], { runs: 1, agent, outDir: path.join(dir, "x") });
  const html = renderHtml(summarize(records));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("invalid --runs is rejected", async () => {
  const { dir, set } = await setup();
  await assert.rejects(runTaskSets([set], { runs: 0, agent: createBaselineMock(), outDir: dir }), /positive integer/);
});

test("the bundled examples run: mixed passes and failures", async () => {
  const sets = await loadTaskSets(path.resolve("examples/tasks"));
  assert.equal(sets.length, 2);
  const out = await tempDir();
  const { records } = await runTaskSets(sets, { runs: 2, agent: createBaselineMock(), outDir: out });
  const byTask = (id: string) => records.filter((r) => r.taskId === id);
  assert.ok(byTask("list-notes").every((r) => r.passed));
  assert.ok(byTask("register-webhook").every((r) => !r.passed), "confusing webhook page should fail");
  assert.ok(byTask("rotate-api-key").every((r) => !r.passed), "undocumented task should fail");
});

test("taskTokens drops stopwords and short words", () => {
  assert.deepEqual(taskTokens("How to list the notes using a token"), ["list", "notes", "token"]);
});
