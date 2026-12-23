import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { evaluateChecks, failedReasons } from "./checks.js";
import { loadDocs, type LoadDocsOptions } from "./docs.js";
import type { Agent, AgentResult, RunMeta, RunRecord, TaskSet } from "./types.js";

export const DEFAULT_MAX_STEPS = 10;
export const VERSION = "0.1.0";

export interface RunOptions {
  runs: number;
  agent: Agent;
  /** Directory that receives runs.jsonl and meta.json. */
  outDir: string;
  docsOptions?: LoadDocsOptions;
  onRecord?: (r: RunRecord) => void;
}

export async function runTaskSets(sets: TaskSet[], opts: RunOptions): Promise<{ records: RunRecord[]; meta: RunMeta }> {
  if (!Number.isInteger(opts.runs) || opts.runs < 1) throw new Error("--runs must be a positive integer");
  await mkdir(opts.outDir, { recursive: true });
  const jsonl = path.join(opts.outDir, "runs.jsonl");
  await writeFile(jsonl, "");

  const startedAt = new Date().toISOString();
  const records: RunRecord[] = [];

  for (const set of sets) {
    for (const task of set.tasks) {
      const docs = await loadDocs(task.docs ?? set.docs, set.baseDir, opts.docsOptions);
      const maxSteps = task.checks.max_steps ?? DEFAULT_MAX_STEPS;
      for (let n = 1; n <= opts.runs; n++) {
        const t0 = Date.now();
        let res: AgentResult;
        try {
          res = await opts.agent.run({ task: task.task, docs, maxSteps });
        } catch (e) {
          res = { finalAnswer: "", steps: 0, error: (e as Error).message };
        }
        const checks = evaluateChecks(res.finalAnswer, res.steps, task.checks);
        let reasons: string[];
        if (res.error) reasons = [`agent error: ${res.error}`];
        else if (!res.finalAnswer.trim()) reasons = ["no answer returned"];
        else reasons = failedReasons(checks);

        const rec: RunRecord = {
          runId: `${set.name}:${task.id}:${n}`,
          taskSet: set.name,
          taskId: task.id,
          run: n,
          agent: opts.agent.name,
          model: opts.agent.model,
          weight: task.weight ?? 1,
          steps: res.steps,
          tokens: res.tokens,
          finalAnswer: res.finalAnswer,
          passed: reasons.length === 0,
          checks,
          failureReason: reasons.length ? reasons.join("; ") : null,
          failureReasons: reasons,
          error: res.error,
          durationMs: Date.now() - t0,
        };
        records.push(rec);
        await appendFile(jsonl, JSON.stringify(rec) + "\n");
        opts.onRecord?.(rec);
      }
    }
  }

  const meta: RunMeta = {
    version: VERSION,
    agent: opts.agent.name,
    model: opts.agent.model,
    runsPerTask: opts.runs,
    startedAt,
    finishedAt: new Date().toISOString(),
    taskSets: sets.map((s) => s.name),
  };
  await writeFile(path.join(opts.outDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
  return { records, meta };
}
