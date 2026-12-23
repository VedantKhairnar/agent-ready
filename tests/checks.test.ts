import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateChecks, failedReasons, parsePattern } from "../src/checks.js";

test("must_contain passes and fails", () => {
  const ok = evaluateChecks("curl -H 'Authorization: Bearer x' /v2/notes", 2, {
    must_contain: ["Authorization: Bearer", "/v2/notes"],
  });
  assert.ok(ok.every((r) => r.passed));

  const bad = evaluateChecks("curl /v2/notes", 2, { must_contain: ["Authorization: Bearer"] });
  assert.equal(bad[0]!.passed, false);
  assert.match(failedReasons(bad)[0]!, /must_contain not satisfied/);
});

test("matching is case-insensitive and regex-based", () => {
  const r = evaluateChecks("POST /v2/Keys/abc/ROTATE", 1, { must_contain: ["/keys/\\S*rotate"] });
  assert.equal(r[0]!.passed, true);
});

test("must_not_contain fails when the pattern appears", () => {
  const r = evaluateChecks("use /v1/hooks", 1, { must_not_contain: ["/v1/"] });
  assert.equal(r[0]!.passed, false);
  assert.match(r[0]!.reason!, /must_not_contain matched/);
  assert.equal(evaluateChecks("use /v2/webhooks", 1, { must_not_contain: ["/v1/"] })[0]!.passed, true);
});

test("max_steps compares steps used with the budget", () => {
  assert.equal(evaluateChecks("a", 3, { max_steps: 3 })[0]!.passed, true);
  const over = evaluateChecks("a", 4, { max_steps: 3 });
  assert.equal(over[0]!.passed, false);
  assert.equal(over[0]!.reason, "exceeded max_steps (4 > 3)");
});

test("invalid regex throws a clear error", () => {
  assert.throws(() => parsePattern("("), /Invalid regex/);
});
