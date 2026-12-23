import type { Checks, CheckResult } from "./types.js";

/**
 * Patterns are case-insensitive regular expressions written as plain strings
 * (so `/v1/` matches the literal text "/v1/").
 */
export function parsePattern(src: string): RegExp {
  try {
    return new RegExp(src, "i");
  } catch (e) {
    throw new Error(`Invalid regex ${JSON.stringify(src)}: ${(e as Error).message}`);
  }
}

export function describePattern(re: RegExp): string {
  return `/${re.source}/${re.flags}`;
}

export function evaluateChecks(answer: string, steps: number, checks: Checks): CheckResult[] {
  const results: CheckResult[] = [];
  for (const src of checks.must_contain ?? []) {
    const re = parsePattern(src);
    const passed = re.test(answer);
    results.push({
      type: "must_contain",
      pattern: describePattern(re),
      passed,
      reason: passed ? undefined : `must_contain not satisfied: ${describePattern(re)}`,
    });
  }
  for (const src of checks.must_not_contain ?? []) {
    const re = parsePattern(src);
    const matched = re.test(answer);
    results.push({
      type: "must_not_contain",
      pattern: describePattern(re),
      passed: !matched,
      reason: matched ? `must_not_contain matched: ${describePattern(re)}` : undefined,
    });
  }
  if (checks.max_steps !== undefined) {
    const passed = steps <= checks.max_steps;
    results.push({
      type: "max_steps",
      pattern: String(checks.max_steps),
      passed,
      reason: passed ? undefined : `exceeded max_steps (${steps} > ${checks.max_steps})`,
    });
  }
  return results;
}

export function failedReasons(results: CheckResult[]): string[] {
  return results.filter((r) => !r.passed).map((r) => r.reason ?? `${r.type} failed`);
}
