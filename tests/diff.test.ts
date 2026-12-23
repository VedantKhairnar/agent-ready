import assert from "node:assert/strict";
import { test } from "node:test";
import { diffSummaries, formatDiff } from "../src/diff.js";
import { summarize } from "../src/score.js";
import { rec } from "./helpers.js";

test("flags regressed, improved, unchanged, added and removed tasks", () => {
  const oldS = summarize([
    rec({ taskId: "regress", passed: true }),
    rec({ taskId: "improve", passed: false }),
    rec({ taskId: "same", passed: true }),
    rec({ taskId: "gone", passed: true }),
  ]);
  const newS = summarize([
    rec({ taskId: "regress", passed: false }),
    rec({ taskId: "improve", passed: true }),
    rec({ taskId: "same", passed: true }),
    rec({ taskId: "fresh", passed: true }),
  ]);
  const d = diffSummaries(oldS, newS);
  const status = Object.fromEntries(d.tasks.map((t) => [t.key, t.status]));
  assert.deepEqual(status, {
    "set/fresh": "added",
    "set/gone": "removed",
    "set/improve": "improved",
    "set/regress": "regressed",
    "set/same": "unchanged",
  });
  assert.deepEqual(d.regressions.map((t) => t.key), ["set/regress"]);
  assert.equal(d.oldScore, 75);
  assert.equal(d.newScore, 75);
  assert.match(formatDiff(d), /1 task\(s\) regressed/);
});

test("no regressions when scores are equal or better", () => {
  const a = summarize([rec({ taskId: "t", passed: false })]);
  const b = summarize([rec({ taskId: "t", passed: true })]);
  const d = diffSummaries(a, b);
  assert.equal(d.regressions.length, 0);
  assert.equal(d.scoreDelta, 100);
  assert.match(formatDiff(d), /No regressions/);
});
