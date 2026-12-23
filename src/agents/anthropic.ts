import type { Agent, AgentInput, AgentResult, DocPage } from "../types.js";

export const DEFAULT_MODEL = "claude-sonnet-5-5";
const MAX_PAGE_CHARS = 40_000;

export interface AnthropicOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  maxTokens?: number;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

interface ContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface ApiResponse {
  content: ContentBlock[];
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
}

const SYSTEM = [
  "You are a developer integrating with a product for the first time.",
  "You may only use the documentation pages available through the read_doc tool; do not rely on prior knowledge of the product.",
  "Read what you need, then call submit_answer with the exact code, command, or HTTP request that completes the task.",
  "If the docs do not contain enough information, say so in the answer instead of guessing.",
].join(" ");

const TOOLS = [
  {
    name: "read_doc",
    description: "Read one documentation page by its id.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string", description: "Page id from the documentation index." } },
      required: ["id"],
    },
  },
  {
    name: "submit_answer",
    description: "Submit the final answer (code, command, or request). Ends the task.",
    input_schema: {
      type: "object",
      properties: { answer: { type: "string" } },
      required: ["answer"],
    },
  },
];

function findPage(docs: DocPage[], id: string): DocPage | undefined {
  return docs.find((d) => d.id === id) ?? docs.find((d) => d.id.endsWith(id));
}

export class AnthropicAgent implements Agent {
  readonly name = "anthropic";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly maxTokens: number;
  private readonly fetchFn: typeof fetch;

  constructor(opts: AnthropicOptions = {}) {
    const key = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!key) {
      throw new Error("ANTHROPIC_API_KEY is not set. Export it, or use --agent mock to run without a key.");
    }
    this.apiKey = key;
    this.model = opts.model ?? DEFAULT_MODEL;
    this.baseUrl = opts.baseUrl ?? "https://api.anthropic.com";
    this.maxTokens = opts.maxTokens ?? 2048;
    this.fetchFn = opts.fetchImpl ?? fetch;
  }

  private async call(messages: unknown[]): Promise<ApiResponse> {
    const res = await this.fetchFn(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens,
        system: SYSTEM,
        tools: TOOLS,
        messages,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Anthropic API error ${res.status}: ${body.slice(0, 300)}`);
    }
    return (await res.json()) as ApiResponse;
  }

  async run(input: AgentInput): Promise<AgentResult> {
    const index = input.docs.map((d) => `- ${d.id}: ${d.title}`).join("\n");
    const messages: unknown[] = [
      {
        role: "user",
        content: `Task:\n${input.task}\n\nDocumentation index:\n${index}\n\nUse read_doc to open pages, then submit_answer.`,
      },
    ];
    const tokens = { input: 0, output: 0 };
    const trace: string[] = [];
    let steps = 0;
    let lastText = "";

    while (steps < input.maxSteps) {
      const resp = await this.call(messages);
      steps++;
      tokens.input += resp.usage?.input_tokens ?? 0;
      tokens.output += resp.usage?.output_tokens ?? 0;
      messages.push({ role: "assistant", content: resp.content });

      const text = resp.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim();
      if (text) lastText = text;
      const toolUses = resp.content.filter((b) => b.type === "tool_use");

      if (toolUses.length === 0) {
        trace.push("end_turn without submit_answer");
        return { finalAnswer: lastText, steps, tokens, trace };
      }

      const results: unknown[] = [];
      for (const tu of toolUses) {
        if (tu.name === "submit_answer") {
          trace.push("submit_answer");
          return { finalAnswer: String(tu.input?.answer ?? ""), steps, tokens, trace };
        }
        if (tu.name === "read_doc") {
          const id = String(tu.input?.id ?? "");
          const page = findPage(input.docs, id);
          trace.push(`read_doc ${id}${page ? "" : " (not found)"}`);
          results.push({
            type: "tool_result",
            tool_use_id: tu.id,
            is_error: !page,
            content: page ? page.text.slice(0, MAX_PAGE_CHARS) : `No page with id "${id}".`,
          });
        } else {
          results.push({ type: "tool_result", tool_use_id: tu.id, is_error: true, content: `Unknown tool ${tu.name}` });
        }
      }
      messages.push({ role: "user", content: results });
    }

    return {
      finalAnswer: lastText,
      steps,
      tokens,
      trace,
      error: `step budget (${input.maxSteps}) exhausted`,
    };
  }
}
