import type { Summary, TaskScore } from "./score.js";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function formatTerminal(s: Summary): string {
  const header = s.meta
    ? `agent: ${s.meta.agent}${s.meta.model ? ` (${s.meta.model})` : ""} | ${s.tasks.length} task(s) | ${s.totalRuns} run(s)`
    : `${s.tasks.length} task(s) | ${s.totalRuns} run(s)`;
  const width = Math.max(4, ...s.tasks.map((t) => t.key.length));
  const lines = [
    `Agent-Ready report - ${header}`,
    `Readiness score: ${s.score} / 100 (${s.verdict})`,
    "",
    `${"task".padEnd(width)}  ${"success".padStart(7)}  ${"runs".padStart(4)}  ${"avg steps".padStart(9)}  top failure`,
  ];
  for (const t of s.tasks) {
    const top = t.failureReasons[0];
    lines.push(
      `${t.key.padEnd(width)}  ${pct(t.successRate).padStart(7)}  ${String(t.runs).padStart(4)}  ${t.avgSteps.toFixed(1).padStart(9)}  ${top ? `${top.reason} (x${top.count})` : "-"}`,
    );
  }
  const reasons = new Map<string, number>();
  for (const t of s.tasks) for (const r of t.failureReasons) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + r.count);
  if (reasons.size) {
    lines.push("", "Most common failure reasons:");
    [...reasons.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .forEach(([r, c]) => lines.push(`  ${c}x  ${r}`));
  }
  return lines.join("\n");
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function taskRow(t: TaskScore): string {
  const w = Math.round(t.successRate * 100);
  const cls = w >= 90 ? "good" : w >= 50 ? "mid" : "bad";
  const reasons = t.failureReasons.length
    ? `<ul>${t.failureReasons.map((r) => `<li><code>${escapeHtml(r.reason)}</code> <span class="n">x${r.count}</span></li>`).join("")}</ul>`
    : `<span class="muted">none</span>`;
  const sample = t.sampleFailure
    ? `<details><summary>Example failing answer</summary><pre>${escapeHtml(t.sampleFailure.answer || "(empty)")}</pre></details>`
    : "";
  return `<tr>
  <td><strong>${escapeHtml(t.taskId)}</strong><div class="muted">${escapeHtml(t.taskSet)}</div></td>
  <td class="rate"><div class="bar"><div class="fill ${cls}" style="width:${w}%"></div></div><span>${w}%</span><div class="muted">${t.passes}/${t.runs} runs</div></td>
  <td>${t.weight}</td>
  <td>${t.avgSteps.toFixed(1)}</td>
  <td>${reasons}${sample}</td>
</tr>`;
}

export function renderHtml(s: Summary): string {
  const sub = s.meta
    ? `${escapeHtml(s.meta.agent)}${s.meta.model ? ` (${escapeHtml(s.meta.model)})` : ""} &middot; ${s.meta.runsPerTask} run(s) per task &middot; ${escapeHtml(s.meta.finishedAt)}`
    : `${s.totalRuns} run(s)`;
  const scoreCls = s.score >= 90 ? "good" : s.score >= 40 ? "mid" : "bad";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent-Ready report</title>
<style>
  body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;background:#f6f7f9;color:#1b1f24}
  main{max-width:980px;margin:0 auto;padding:32px 20px}
  h1{margin:0 0 4px;font-size:22px}
  .muted{color:#6a737d;font-size:12px}
  .score{display:flex;align-items:baseline;gap:14px;background:#fff;border:1px solid #e1e4e8;border-radius:12px;padding:20px 24px;margin:20px 0}
  .score .num{font-size:56px;font-weight:700;line-height:1}
  .score .num.good{color:#1a7f37}.score .num.mid{color:#bf8700}.score .num.bad{color:#cf222e}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e1e4e8;border-radius:12px;overflow:hidden}
  th,td{text-align:left;padding:12px 14px;border-bottom:1px solid #eaecef;vertical-align:top}
  th{background:#fafbfc;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#57606a}
  .rate{min-width:150px}.bar{height:8px;background:#eaecef;border-radius:4px;overflow:hidden;margin-bottom:4px}
  .fill{height:100%}.fill.good{background:#2da44e}.fill.mid{background:#d4a72c}.fill.bad{background:#cf222e}
  ul{margin:0;padding-left:18px}code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  pre{background:#f6f8fa;padding:10px;border-radius:6px;overflow:auto;white-space:pre-wrap}
  .n{color:#6a737d}details{margin-top:8px}
</style></head><body><main>
<h1>Agent-Ready report</h1>
<div class="muted">${sub}</div>
<div class="score"><div class="num ${scoreCls}">${s.score}</div><div><div><strong>/ 100 &middot; ${escapeHtml(s.verdict)}</strong></div>
<div class="muted">${s.passes} of ${s.totalRuns} runs passed every check. Score is the weight-averaged task success rate.</div></div></div>
<table><thead><tr><th>Task</th><th>Success</th><th>Weight</th><th>Avg steps</th><th>Failure reasons</th></tr></thead>
<tbody>
${s.tasks.map(taskRow).join("\n")}
</tbody></table>
</main></body></html>
`;
}
