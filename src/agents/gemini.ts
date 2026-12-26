import type { Agent, AgentInput, AgentResult, DocPage } from "../types.js";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const MAX_PAGE_CHARS = 40_000;

export interface GeminiOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

interface Part {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}
interface Content {
  role: "user" | "model";
  parts: Part[];
}
interface ApiResponse {
  candidates?: Array<{ content?: Content }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

const SYSTEM = [
  "You are a developer integrating with a product for the first time.",
  "You may only use the documentation pages available through the read_doc function; do not rely on prior knowledge of the product.",
  "Read what you need, then call submit_answer with the exact code, command, or HTTP request that completes the task.",
  "If the docs do not contain enough information, say so in the answer instead of guessing.",
].join(" ");

const TOOLS = [
  {
    functionDeclarations: [
      {
        name: "read_doc",
        description: "Read one documentation page by its id.",
        parameters: {
          type: "OBJECT",
          properties: { id: { type: "STRING", description: "Page id from the documentation index." } },
          required: ["id"],
        },
      },
      {
        name: "submit_answer",
        description: "Submit the final answer (code, command, or request). Ends the task.",
        parameters: { type: "OBJECT", properties: { answer: { type: "STRING" } }, required: ["answer"] },
      },
    ],
  },
];

function findPage(docs: DocPage[], id: string): DocPage | undefined {
  return docs.find((d) => d.id === id) ?? docs.find((d) => d.id.endsWith(id));
}

export class GeminiAgent implements Agent {
  readonly name = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: GeminiOptions = {}) {
    const key = opts.apiKey ?? process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY is not set. Export it, or use --agent mock to run without a key.");
    }
    this.apiKey = key;
    this.model = opts.model ?? DEFAULT_GEMINI_MODEL;
    this.baseUrl = opts.baseUrl ?? "https://generativelanguage.googleapis.com";
    this.fetchFn = opts.fetchImpl ?? fetch;
  }

  private async call(contents: Content[]): Promise<ApiResponse> {
    // Retry transient errors (rate limit / overload) with a short backoff.
    let lastErr = "";
    for (const delay of [0, 800, 2500]) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      const res = await this.fetchFn(`${this.baseUrl}/v1beta/models/${this.model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          tools: TOOLS,
          contents,
        }),
      });
      if (res.ok) return (await res.json()) as ApiResponse;
      const body = await res.text().catch(() => "");
      lastErr = `Gemini API error ${res.status}: ${body.slice(0, 300)}`;
      if (![429, 500, 503].includes(res.status)) break;
    }
    throw new Error(lastErr);
  }

  async run(input: AgentInput): Promise<AgentResult> {
    const index = input.docs.map((d) => `- ${d.id}: ${d.title}`).join("\n");
    const contents: Content[] = [
      {
        role: "user",
        parts: [{ text: `Task:\n${input.task}\n\nDocumentation index:\n${index}\n\nUse read_doc to open pages, then submit_answer.` }],
      },
    ];
    const tokens = { input: 0, output: 0 };
    const trace: string[] = [];
    let steps = 0;
    let lastText = "";

    while (steps < input.maxSteps) {
      const resp = await this.call(contents);
      steps++;
      tokens.input += resp.usageMetadata?.promptTokenCount ?? 0;
      tokens.output += resp.usageMetadata?.candidatesTokenCount ?? 0;
      const content = resp.candidates?.[0]?.content;
      const parts = content?.parts ?? [];
      contents.push({ role: "model", parts });

      const text = parts.map((p) => p.text ?? "").join("\n").trim();
      if (text) lastText = text;
      const calls = parts.filter((p) => p.functionCall).map((p) => p.functionCall!);

      if (calls.length === 0) {
        trace.push("end_turn without submit_answer");
        return { finalAnswer: lastText, steps, tokens, trace };
      }

      const responses: Part[] = [];
      for (const fc of calls) {
        if (fc.name === "submit_answer") {
          trace.push("submit_answer");
          return { finalAnswer: String(fc.args?.answer ?? ""), steps, tokens, trace };
        }
        if (fc.name === "read_doc") {
          const id = String(fc.args?.id ?? "");
          const page = findPage(input.docs, id);
          trace.push(`read_doc ${id}${page ? "" : " (not found)"}`);
          responses.push({
            functionResponse: {
              name: "read_doc",
              response: page ? { content: page.text.slice(0, MAX_PAGE_CHARS) } : { error: `No page with id "${id}".` },
            },
          });
        } else {
          responses.push({ functionResponse: { name: fc.name, response: { error: `Unknown function ${fc.name}` } } });
        }
      }
      contents.push({ role: "user", parts: responses });
    }

    return { finalAnswer: lastText, steps, tokens, trace, error: `step budget (${input.maxSteps}) exhausted` };
  }
}
