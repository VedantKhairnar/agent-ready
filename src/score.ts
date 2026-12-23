import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { RunMeta, RunRecord } from "./types.js";

export interface TaskScore {
  key: string; // "<taskSet>/<taskId>"
  taskSet: string;
  taskId: string;
  weight: number;
  runs: number;
  passes: number;
  successRate: number; // 0..1
  avgSteps: number;
  failureReasons: { reason: string; count: number }[];
  sampleFailure?: { runId: string; answer: string; reason: string };
}

export interface Summary {
  /** 0..100. See README: weighted mean of per-task success rates. */
  score: number;
  verdict: string;
  totalRuns: number;
  passes: number;
  tasks: TaskScore[];
  meta?: RunMeta;
}

export function verdictFor(score: number): string {
  if (score >= 90) return "ready";
  if (score >= 70) return "mostly ready";
  if (score >= 40) return "needs work";
  return "not ready";
}

/**
 * Readiness score = 100 * sum(weight_t * successRate_t) / sum(weight_t),
 * where successRate_t is the share of runs of task t that passed every check.
 */
export function summarize(records: RunRecord[], meta?: RunMeta): Summary {
  const groups = new Map<string, RunRecord[]>();
  for (const r of records) {
    const k = `${r.taskSet}/${r.taskId}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }

  const tasks: TaskScore[] = [...groups.entries()].map(([key, rs]) => {
    const first = rs[0]!;
    const passes = rs.filter((r) => r.passed).length;
    const counts = new Map<string, number>();
    for (const r of rs) for (const reason of r.failureReasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    const failureReasons = [...counts.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
    const firstFail = rs.find((r) => !r.passed);
    return {
      key,
      taskSet: first.taskSet,
      taskId: first.taskId,
      weight: first.weight,
      runs: rs.length,
      passes,
      successRate: passes / rs.length,
      avgSteps: rs.reduce((a, r) => a + r.steps, 0) / rs.length,
      failureReasons,
      sampleFailure: firstFail
        ? { runId: firstFail.runId, answer: firstFail.finalAnswer, reason: firstFail.failureReason ?? "" }
        : undefined,
    };
  });

  const totalWeight = tasks.reduce((a, t) => a + t.weight, 0);
  const raw = totalWeight === 0 ? 0 : (100 * tasks.reduce((a, t) => a + t.weight * t.successRate, 0)) / totalWeight;
  const score = Math.round(raw * 10) / 10;
  return {
    score,
    verdict: verdictFor(score),
    totalRuns: records.length,
    passes: records.filter((r) => r.passed).length,
    tasks,
    meta,
  };
}

/** Load a runs directory (runs.jsonl + optional meta.json) or a runs.jsonl file. */
export async function loadRuns(target: string): Promise<{ records: RunRecord[]; meta?: RunMeta }> {
  const abs = path.resolve(target);
  let st;
  try {
    st = await stat(abs);
  } catch {
    throw new Error(`Runs path not found: ${target}`);
  }
  const jsonl = st.isDirectory() ? path.join(abs, "runs.jsonl") : abs;
  const dir = path.dirname(jsonl);
  let content: string;
  try {
    content = await readFile(jsonl, "utf8");
  } catch {
    throw new Error(`No runs.jsonl found at ${jsonl}`);
  }
  const records = content
    .split("\n")
    .filter((l) => l.trim())
    .map((l, i) => {
      try {
        return JSON.parse(l) as RunRecord;
      } catch {
        throw new Error(`${jsonl}: invalid JSON on line ${i + 1}`);
      }
    });
  if (records.length === 0) throw new Error(`${jsonl} contains no runs`);
  let meta: RunMeta | undefined;
  try {
    meta = JSON.parse(await readFile(path.join(dir, "meta.json"), "utf8")) as RunMeta;
  } catch {
    meta = undefined;
  }
  return { records, meta };
}
