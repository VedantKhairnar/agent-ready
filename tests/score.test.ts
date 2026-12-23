import assert from "node:assert/strict";
import { test } from "node:test";
import { summarize, verdictFor } from "../src/score.js";
import { rec } from "./helpers.js";

test("per-task success rate and weighted score", () => {
  const records = [
    // task a: 2/4 pass, weight 1
    rec({ taskId: "a", passed: true, run: 1 }),
    rec({ taskId: "a", passed: true, run: 2 }),
    rec({ taskId: "a", passed: false, run: 3 }),
    rec({ taskId: "a", passed: false, run: 4 }),
    // task b: 1/1 pass, weight 3
    rec({ taskId: "b", passed: true, weight: 3 }),
  ];
  const s = summarize(records);
  const a = s.tasks.find((t) => t.taskId === "a")!;
  assert.equal(a.successRate, 0.5);
  assert.equal(a.runs, 4);
  // (1*0.5 + 3*1) / 4 = 0.875
  assert.equal(s.score, 87.5);
  assert.equal(s.verdict, "mostly ready");
  assert.equal(s.passes, 3);
  assert.equal(s.totalRuns, 5);
});

test("failure reasons are counted and sorted", () => {
  const s = summarize([
    rec({ taskId: "a", passed: false, failureReasons: ["r1"] }),
    rec({ taskId: "a", passed: false, failureReasons: ["r2", "r1"] }),
    rec({ taskId: "a", passed: false, failureReasons: ["r1"] }),
  ]);
  assert.deepEqual(s.tasks[0]!.failureReasons, [
    { reason: "r1", count: 3 },
    { reason: "r2", count: 1 },
  ]);
  assert.ok(s.tasks[0]!.sampleFailure);
});

test("empty input scores 0 and verdict thresholds", () => {
  assert.equal(summarize([]).score, 0);
  assert.equal(verdictFor(95), "ready");
  assert.equal(verdictFor(70), "mostly ready");
  assert.equal(verdictFor(40), "needs work");
  assert.equal(verdictFor(39.9), "not ready");
});
