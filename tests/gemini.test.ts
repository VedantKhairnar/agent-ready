import assert from "node:assert/strict";
import { test } from "node:test";
import { GeminiAgent } from "../src/agents/gemini.js";
import { createAgent } from "../src/agents/index.js";
import type { DocPage } from "../src/types.js";

const docs: DocPage[] = [{ id: "notes.html", title: "Notes", text: "GET /v2/notes", codeBlocks: [] }];

function stubFetch(responses: unknown[], seen: { url: string; init: RequestInit }[] = []): typeof fetch {
  let i = 0;
  return (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify(responses[i++]), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}
const fc = (name: string, args: Record<string, unknown>) => ({
  candidates: [{ content: { role: "model", parts: [{ functionCall: { name, args } }] } }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
});

test("missing Gemini key gives a clean error", () => {
  const saved = [process.env.GEMINI_API_KEY, process.env.GOOGLE_API_KEY];
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  try {
    assert.throws(() => createAgent("gemini"), /GEMINI_API_KEY is not set/);
  } finally {
    if (saved[0] !== undefined) process.env.GEMINI_API_KEY = saved[0];
    if (saved[1] !== undefined) process.env.GOOGLE_API_KEY = saved[1];
  }
});

test("gemini tool loop: read_doc then submit_answer (stubbed fetch)", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const agent = new GeminiAgent({
    apiKey: "test-key",
    fetchImpl: stubFetch([fc("read_doc", { id: "notes.html" }), fc("submit_answer", { answer: "GET /v2/notes" })], seen),
  });
  const r = await agent.run({ task: "list notes", docs, maxSteps: 5 });
  assert.equal(r.finalAnswer, "GET /v2/notes");
  assert.equal(r.steps, 2);
  assert.deepEqual(r.trace, ["read_doc notes.html", "submit_answer"]);
  assert.equal(r.tokens?.input, 20);
  assert.match(seen[0]!.url, /models\/gemini-2\.5-flash:generateContent/);
  assert.equal((seen[0]!.init.headers as Record<string, string>)["x-goog-api-key"], "test-key");
});

test("gemini step budget exhaustion is reported", async () => {
  const loop = fc("read_doc", { id: "nope" });
  const agent = new GeminiAgent({ apiKey: "k", fetchImpl: stubFetch([loop, loop, loop]) });
  const r = await agent.run({ task: "t", docs, maxSteps: 2 });
  assert.match(r.error ?? "", /step budget/);
});

test("gemini non-retryable API error surfaces", async () => {
  const fetchImpl = (async () => new Response("bad key", { status: 400 })) as unknown as typeof fetch;
  const agent = new GeminiAgent({ apiKey: "k", fetchImpl });
  await assert.rejects(agent.run({ task: "t", docs, maxSteps: 2 }), /Gemini API error 400/);
});
