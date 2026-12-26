# Agent-Ready

A readiness score for how well AI agents can use your product's docs.

More and more developers (and the agents working for them) learn a product by
reading its docs. Companies increasingly ask "can an LLM actually use our
docs?", but almost nobody tests it. Agent-Ready gives an agent real tasks
("make an authenticated request that lists X"), runs them several times against
your docs, checks the answers, and reports a 0-100 readiness score, the common
failure reasons, and whether a docs change made things better or worse.

> **Status: v0.** Answers are checked statically (regex checks on the agent's
> final answer). Generated calls are not executed yet; sandboxed execution is
> next. See [Roadmap](#roadmap). No benchmark results are published yet.

## Quickstart

Requires Node 20+.

```sh
npm install
npm run build

# Run the bundled examples with the deterministic baseline agent (no API key)
npx agent-ready run examples/tasks --runs 5 --agent mock --out runs/demo

# Terminal summary + self-contained HTML report (runs/demo/report.html)
npx agent-ready report runs/demo

# Compare two runs (e.g. before/after a docs change)
npx agent-ready diff runs/before runs/after --fail-on-regression
```

During development, `npm run dev -- run examples/tasks` runs the CLI from
source.

Using a real model:

```sh
export ANTHROPIC_API_KEY=...
npx agent-ready run examples/tasks --runs 5 --agent anthropic --model claude-sonnet-5-5

# or Gemini
export GEMINI_API_KEY=...
npx agent-ready run examples/tasks --runs 5 --agent gemini
```

### Demo output

From the bundled sample docs (a fictional "Acme Notes" API) with the baseline
`mock` agent. This is a demo of the report format, **not a benchmark**:

```
Readiness score: 57.1 / 100 (needs work)

task                            success  runs  avg steps  top failure
acme-advanced/authenticate         100%     5        2.0  -
acme-advanced/register-webhook       0%     5        2.0  must_not_contain matched: /\/v1\//i (x5)
acme-advanced/rotate-api-key         0%     5        2.0  must_contain not satisfied: /\/keys\/\S*rotate/i (x5)
acme-basics/list-notes             100%     5        2.0  -
acme-basics/create-note            100%     5        2.0  -
acme-basics/next-page              100%     5        2.0  -
```

The sample docs include a deliberately confusing page (`webhooks.html` shows
two conflicting endpoints) and a task the docs never cover (key rotation), so
you can see both kinds of failure.

## Task files

A task set is a JSON file (or a directory of them):

```json
{
  "name": "acme-basics",
  "docs": ["../sample-docs"],
  "tasks": [
    {
      "id": "list-notes",
      "task": "List the 10 most recent notes using bearer-token authentication.",
      "weight": 1,
      "checks": {
        "must_contain": ["Authorization: Bearer", "/v2/notes", "limit=10"],
        "must_not_contain": ["/v1/"],
        "max_steps": 4
      }
    }
  ]
}
```

- `docs`: local files, directories (`.html`, `.md`, `.txt`, read recursively),
  or `http(s)` URLs. Relative paths resolve against the task file. A task can
  set its own `docs` to override the set's.
- `checks.must_contain` / `must_not_contain`: regexes, matched
  case-insensitively against the agent's final answer. Write them as plain
  strings (`"/v1/"` matches the literal text `/v1/`).
- `checks.max_steps`: the agent must finish within this many steps (model
  turns). Default budget is 10.
- `weight`: importance in the score. Default 1.

A run **passes** only if the agent returns an answer and every check passes.

## Agents

| Agent | What it is |
|---|---|
| `mock` | Deterministic baseline, no LLM. Opens the single best keyword-matching page and answers with its first two code blocks. It measures how findable and unambiguous an answer is for a naive reader. Useful for demos, tests, and CI smoke checks. |
| `gemini` | Gemini through the Gemini API (function calling, plain `fetch`), same tools and rules as `anthropic`. Needs `GEMINI_API_KEY`. Default model `gemini-2.5-flash`. Retries 429/500/503. Unit-tested with a stubbed API; one task (`next-page`) also verified end to end against the live API (read docs, then submitted a passing answer). A full live run was cut short by free-tier quota limits, so no benchmark is published. |
| `anthropic` | Claude through the Messages API using plain `fetch` (no SDK). The agent sees only a docs index and two tools, `read_doc` and `submit_answer`, and is told not to use prior knowledge. Needs `ANTHROPIC_API_KEY`; fails with a clear error without it. |

Adding an agent means implementing `run(input) => { finalAnswer, steps, tokens?, error? }`
(see `src/types.ts`).

## Score

Each task has a **success rate**: the share of its runs that passed. The
**readiness score** is the weight-averaged success rate:

```
score = 100 * sum(weight_t * successRate_t) / sum(weight_t)
```

Verdicts: `>= 90` ready, `>= 70` mostly ready, `>= 40` needs work, otherwise
not ready. Agent errors, empty answers, and exceeded step budgets count as
failures. Use several runs per task: a task that passes 3 of 5 runs scores 60%,
which usually means the docs are ambiguous rather than wrong.

`agent-ready diff old/ new/` compares per-task rates and flags tasks that
regressed, improved, or were added/removed. With `--fail-on-regression` it
exits 1 if any task got worse.

## Output files

`run` writes to `--out` (default `runs/<timestamp>`):

- `runs.jsonl`: one record per run (task, run id, steps, tokens when the agent
  reports them, final answer, per-check results, failure reasons).
- `meta.json`: agent, model, runs per task, timestamps.
- `report.html`: written by `report`.

## GitHub Action example

Not enabled in this repo; copy it into your docs repo to check readiness on
every docs change (uses the `mock` baseline so no secrets are needed; swap in
`anthropic` and a secret for a real-model check):

```yaml
name: docs-agent-readiness
on: pull_request
jobs:
  readiness:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: git clone --depth 1 https://github.com/VedantKhairnar/agent-ready /tmp/agent-ready
      - run: cd /tmp/agent-ready && npm ci && npm run build
      - run: node /tmp/agent-ready/dist/cli.js run agent-tasks/ --runs 3 --agent mock --out runs/pr
      - run: node /tmp/agent-ready/dist/cli.js report runs/pr
      - uses: actions/upload-artifact@v4
        with: { name: agent-ready-report, path: runs/pr/report.html }
```

## Development

```sh
npm test         # unit + end-to-end tests (node --test, no API key or network needed)
npm run build    # tsc -> dist/
npm run typecheck
```

## Roadmap

Not built yet:

- Sandboxed execution (Docker) of the generated commands/requests against a
  mock or staging API, instead of static answer checks.
- Flight Recorder integration: record every agent run (steps, tool calls,
  cost) so failed runs can be replayed.
- Tasks for MCP servers' docs and tool descriptions.
- CI gates: score thresholds and pull-request comments (today: `diff` exit code).
- A public benchmark of popular APIs' docs across several models.

## License

MIT
