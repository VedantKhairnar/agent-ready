#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createAgent } from "./agents/index.js";
import { diffSummaries, formatDiff } from "./diff.js";
import { formatTerminal, renderHtml } from "./report.js";
import { runTaskSets, VERSION } from "./runner.js";
import { loadRuns, summarize } from "./score.js";
import { loadTaskSets } from "./spec.js";

const HELP = `agent-ready ${VERSION}
A readiness score for how well AI agents can use your docs.

Usage:
  agent-ready run <tasks.json|dir> [--runs 5] [--agent mock|anthropic|gemini] [--model <id>] [--out <dir>]
  agent-ready report <runs-dir> [--html <file>]
  agent-ready diff <old-runs-dir> <new-runs-dir> [--fail-on-regression]
  agent-ready --help | --version

Agents:
  mock       Deterministic keyword-reader baseline. No API key needed.
  anthropic  Claude via the Messages API. Needs ANTHROPIC_API_KEY.
  gemini     Gemini via the Gemini API. Needs GEMINI_API_KEY.
`;

interface Parsed {
  positional: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set(["help", "version", "fail-on-regression"]);

function parseArgs(argv: string[]): Parsed {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h") flags.help = true;
    else if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
      if (inline !== undefined) flags[k] = inline;
      else if (BOOLEAN_FLAGS.has(k)) flags[k] = true;
      else {
        const v = argv[++i];
        if (v === undefined || v.startsWith("--")) throw new Error(`Flag --${k} needs a value`);
        flags[k] = v;
      }
    } else positional.push(a);
  }
  return { positional, flags };
}

const str = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);

async function main(argv: string[]): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  if (flags.version) {
    console.log(VERSION);
    return 0;
  }
  const [cmd, ...rest] = positional;
  if (flags.help || !cmd || cmd === "help") {
    console.log(HELP);
    return cmd || flags.help ? 0 : 1;
  }

  if (cmd === "run") {
    const target = rest[0];
    if (!target) throw new Error("Usage: agent-ready run <tasks.json|dir> [options]");
    const runs = Number(str(flags.runs) ?? 5);
    const agentName = str(flags.agent) ?? "mock";
    const agent = createAgent(agentName, { model: str(flags.model) });
    const sets = await loadTaskSets(target);
    const outDir = path.resolve(str(flags.out) ?? path.join("runs", new Date().toISOString().replace(/[:.]/g, "-")));
    const total = sets.reduce((a, s) => a + s.tasks.length, 0) * runs;
    console.log(`Running ${total} run(s): ${sets.length} task set(s), ${runs} run(s) per task, agent=${agent.name}${agent.model ? ` (${agent.model})` : ""}`);
    const { records, meta } = await runTaskSets(sets, { runs, agent, outDir });
    console.log(`Wrote ${records.length} run(s) to ${outDir}\n`);
    console.log(formatTerminal(summarize(records, meta)));
    console.log(`\nNext: agent-ready report ${outDir}`);
    return 0;
  }

  if (cmd === "report") {
    const dir = rest[0];
    if (!dir) throw new Error("Usage: agent-ready report <runs-dir> [--html <file>]");
    const { records, meta } = await loadRuns(dir);
    const summary = summarize(records, meta);
    console.log(formatTerminal(summary));
    const htmlPath = path.resolve(str(flags.html) ?? path.join(path.resolve(dir).endsWith(".jsonl") ? path.dirname(dir) : dir, "report.html"));
    await mkdir(path.dirname(htmlPath), { recursive: true });
    await writeFile(htmlPath, renderHtml(summary));
    console.log(`\nHTML report: ${htmlPath}`);
    return 0;
  }

  if (cmd === "diff") {
    const [oldDir, newDir] = rest;
    if (!oldDir || !newDir) throw new Error("Usage: agent-ready diff <old-runs-dir> <new-runs-dir> [--fail-on-regression]");
    const [o, n] = await Promise.all([loadRuns(oldDir), loadRuns(newDir)]);
    const d = diffSummaries(summarize(o.records, o.meta), summarize(n.records, n.meta));
    console.log(formatDiff(d));
    return flags["fail-on-regression"] && d.regressions.length > 0 ? 1 : 0;
  }

  throw new Error(`Unknown command "${cmd}". Run agent-ready --help.`);
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: Error) => {
    console.error(`error: ${e.message}`);
    process.exit(2);
  },
);
