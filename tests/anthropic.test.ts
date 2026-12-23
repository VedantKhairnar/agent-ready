import assert from "node:assert/strict";
import { test } from "node:test";
import { AnthropicAgent } from "../src/agents/anthropic.js";
import { createAgent } from "../src/agents/index.js";
import type { DocPage } from "../src/types.js";

const docs: DocPage[] = [{ id: "notes.html", title: "Notes", text: "GET /v2/notes", codeBlocks: [] }];

function stubFetch(responses: unknown[], seen: { url: string; init: RequestInit }[] = []): typeof fetch {
  let i = 0;
  return (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const body = responses[i++];
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

test("missing API key gives a clean error", () => {
  const old = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    assert.throws(() => new AnthropicAgent(), /ANTHROPIC_API_KEY is not set/);
    assert.throws(() => createAgent("anthropic"), /ANTHROPIC_API_KEY is not set/);
  } finally {
    if (old !== undefined) process.env.ANTHROPIC_API_KEY = old;
  }
});

test("unknown agent name is rejected", () => {
  assert.throws(() => createAgent("gpt-nope"), /Unknown agent/);
});

test("tool loop: read_doc then submit_answer (stubbed fetch, no network)", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fetchImpl = stubFetch(
    [
      {
        content: [{ type: "tool_use", id: "t1", name: "read_doc", input: { id: "notes.html" } }],
        usage: { input_tokens: 100, output_tokens: 10 },
      },
      {
        content: [{ type: "tool_use", id: "t2", name: "submit_answer", input: { answer: "curl /v2/notes" } }],
        usage: { input_tokens: 150, output_tokens: 20 },
      },
    ],
    seen,
  );
  const agent = new AnthropicAgent({ apiKey: "test-key", fetchImpl });
  const res = await agent.run({ task: "list notes", docs, maxSteps: 5 });
  assert.equal(res.finalAnswer, "curl /v2/notes");
  assert.equal(res.steps, 2);
  assert.deepEqual(res.tokens, { input: 250, output: 30 });
  assert.deepEqual(res.trace, ["read_doc notes.html", "submit_answer"]);

  assert.equal(seen.length, 2);
  assert.equal(seen[0]!.url, "https://api.anthropic.com/v1/messages");
  const headers = seen[0]!.init.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "test-key");
  const body = JSON.parse(String(seen[1]!.init.body));
  assert.equal(body.model, "claude-sonnet-5-5");
  // second request carries the doc text back as a tool_result
  const last = body.messages.at(-1);
  assert.equal(last.content[0].type, "tool_result");
  assert.equal(last.content[0].content, "GET /v2/notes");
});

test("step budget exhaustion is reported as an error", async () => {
  const loop = { content: [{ type: "tool_use", id: "t", name: "read_doc", input: { id: "notes.html" } }] };
  const agent = new AnthropicAgent({ apiKey: "k", fetchImpl: stubFetch([loop, loop, loop]) });
  const res = await agent.run({ task: "x", docs, maxSteps: 2 });
  assert.equal(res.steps, 2);
  assert.match(res.error!, /step budget \(2\) exhausted/);
});

test("HTTP errors surface with status", async () => {
  const fetchImpl = (async () => new Response("bad key", { status: 401 })) as unknown as typeof fetch;
  const agent = new AnthropicAgent({ apiKey: "k", fetchImpl });
  await assert.rejects(agent.run({ task: "x", docs, maxSteps: 2 }), /Anthropic API error 401/);
});
