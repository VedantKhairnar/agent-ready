import type { Summary } from "./score.js";

export type DiffStatus = "regressed" | "improved" | "unchanged" | "added" | "removed";

export interface TaskDiff {
  key: string;
  oldRate?: number;
  newRate?: number;
  delta?: number;
  status: DiffStatus;
}

export interface DiffResult {
  oldScore: number;
  newScore: number;
  scoreDelta: number;
  tasks: TaskDiff[];
  regressions: TaskDiff[];
}

const EPS = 1e-9;

export function diffSummaries(oldS: Summary, newS: Summary): DiffResult {
  const oldMap = new Map(oldS.tasks.map((t) => [t.key, t]));
  const newMap = new Map(newS.tasks.map((t) => [t.key, t]));
  const keys = [...new Set([...oldMap.keys(), ...newMap.keys()])].sort();
  const tasks: TaskDiff[] = keys.map((key) => {
    const o = oldMap.get(key);
    const n = newMap.get(key);
    if (!o) return { key, newRate: n!.successRate, status: "added" };
    if (!n) return { key, oldRate: o.successRate, status: "removed" };
    const delta = n.successRate - o.successRate;
    const status: DiffStatus = delta < -EPS ? "regressed" : delta > EPS ? "improved" : "unchanged";
    return { key, oldRate: o.successRate, newRate: n.successRate, delta, status };
  });
  return {
    oldScore: oldS.score,
    newScore: newS.score,
    scoreDelta: Math.round((newS.score - oldS.score) * 10) / 10,
    tasks,
    regressions: tasks.filter((t) => t.status === "regressed"),
  };
}

const pct = (x?: number) => (x === undefined ? "-" : `${Math.round(x * 100)}%`);

export function formatDiff(d: DiffResult): string {
  const sign = d.scoreDelta > 0 ? "+" : "";
  const lines = [
    `Readiness score: ${d.oldScore} -> ${d.newScore} (${sign}${d.scoreDelta})`,
    d.regressions.length
      ? `${d.regressions.length} task(s) regressed`
      : "No regressions",
    "",
  ];
  const width = Math.max(4, ...d.tasks.map((t) => t.key.length));
  lines.push(`${"task".padEnd(width)}  ${"old".padStart(5)}  ${"new".padStart(5)}  status`);
  for (const t of d.tasks) {
    lines.push(`${t.key.padEnd(width)}  ${pct(t.oldRate).padStart(5)}  ${pct(t.newRate).padStart(5)}  ${t.status}`);
  }
  return lines.join("\n");
}
