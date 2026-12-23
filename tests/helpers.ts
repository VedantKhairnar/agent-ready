import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RunRecord } from "../src/types.js";

export async function tempDir(prefix = "agent-ready-"): Promise<string> {
  return mkdtemp(path.join(tmpdir(), prefix));
}

export async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, content);
  }
}

export function rec(partial: Partial<RunRecord> & Pick<RunRecord, "taskId" | "passed">): RunRecord {
  const reasons = partial.passed ? [] : partial.failureReasons ?? ["must_contain not satisfied: /x/i"];
  return {
    runId: `${partial.taskSet ?? "set"}:${partial.taskId}:${partial.run ?? 1}`,
    taskSet: "set",
    run: 1,
    agent: "mock",
    weight: 1,
    steps: 2,
    finalAnswer: "answer",
    checks: [],
    failureReason: reasons.length ? reasons.join("; ") : null,
    failureReasons: reasons,
    durationMs: 1,
    ...partial,
  };
}
