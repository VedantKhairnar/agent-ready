import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTaskSet } from "../src/spec.js";

const base = { docs: ["d"], tasks: [{ id: "t1", task: "do it", checks: { must_contain: ["x"] } }] };

test("parses a valid task set with defaults", () => {
  const set = parseTaskSet({ name: "n", ...base }, "/tmp/set.json");
  assert.equal(set.name, "n");
  assert.equal(set.tasks[0]!.weight, 1);
  assert.equal(set.baseDir, "/tmp");
});

test("name defaults to the file name", () => {
  assert.equal(parseTaskSet(base, "/tmp/my-set.json").name, "my-set");
});

test("rejects bad input with a readable message", () => {
  assert.throws(() => parseTaskSet({ ...base, tasks: [] }, "f.json"), /non-empty array/);
  assert.throws(() => parseTaskSet({ docs: ["d"], tasks: [{ id: "a", task: "t", checks: {} }] }, "f.json"), /at least one check/);
  assert.throws(
    () => parseTaskSet({ docs: ["d"], tasks: [{ id: "a", task: "t", checks: { must_contain: ["("] } }] }, "f.json"),
    /Invalid regex/,
  );
  assert.throws(
    () => parseTaskSet({ tasks: [{ id: "a", task: "t", checks: { max_steps: 2 } }] }, "f.json"),
    /no docs/,
  );
  assert.throws(
    () =>
      parseTaskSet(
        { docs: ["d"], tasks: [{ id: "a", task: "t", checks: { max_steps: 1 } }, { id: "a", task: "t", checks: { max_steps: 1 } }] },
        "f.json",
      ),
    /duplicate task id/,
  );
});
