import type { Agent, AgentInput, AgentResult, DocPage } from "../types.js";

export type MockScript = (input: AgentInput) => AgentResult | Promise<AgentResult>;

/** Scriptable agent. Used in tests and for deterministic demos. */
export class MockAgent implements Agent {
  readonly name: string;
  readonly model?: string;
  constructor(private readonly script: MockScript, name = "mock", model?: string) {
    this.name = name;
    this.model = model;
  }
  run(input: AgentInput): Promise<AgentResult> {
    return Promise.resolve(this.script(input));
  }
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "using", "use", "how", "show",
  "what", "when", "where", "which", "your", "can", "you", "its", "all", "any", "are", "has",
  "have", "will", "without", "then", "than", "them", "they", "make", "write", "give", "get",
]);

export function taskTokens(task: string): string[] {
  const words = task.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOPWORDS.has(w)))];
}

function pageScore(page: DocPage, tokens: string[]): number {
  const hay = `${page.title}\n${page.text}`.toLowerCase();
  const titleHay = page.title.toLowerCase();
  let score = 0;
  for (const t of tokens) {
    const stem = t.slice(0, Math.min(t.length, 6));
    if (hay.includes(stem)) score += 1;
    if (titleHay.includes(stem)) score += 1;
  }
  return score;
}

/**
 * A deterministic, non-LLM baseline: a naive reader that opens the single
 * best keyword-matching page and answers with its first two code blocks
 * (or the lines that mention the task's keywords). It measures how findable
 * and unambiguous an answer is in the docs, not how smart an agent is.
 */
export function baselineScript(input: AgentInput): AgentResult {
  const tokens = taskTokens(input.task);
  const ranked = input.docs
    .map((p) => ({ p, s: pageScore(p, tokens) }))
    .sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id));
  const best = ranked[0];

  if (!best || best.s === 0) {
    if (input.maxSteps < 1) return { finalAnswer: "", steps: 0, error: "step budget exhausted" };
    return { finalAnswer: "", steps: 1, trace: ["search: no page matched"] };
  }
  const needed = 2; // read the page, then answer
  if (input.maxSteps < needed) {
    return { finalAnswer: "", steps: input.maxSteps, error: `step budget (${input.maxSteps}) exhausted` };
  }
  const page = best.p;
  let answer: string;
  if (page.codeBlocks.length > 0) {
    answer = page.codeBlocks.slice(0, 2).join("\n\n");
  } else {
    answer = page.text
      .split("\n")
      .filter((l) => tokens.some((t) => l.toLowerCase().includes(t.slice(0, Math.min(t.length, 6)))))
      .slice(0, 3)
      .join("\n");
  }
  return { finalAnswer: answer, steps: needed, trace: [`read_doc ${page.id}`, "submit_answer"] };
}

export function createBaselineMock(): Agent {
  return new MockAgent(baselineScript, "mock", "baseline-keyword-reader");
}
