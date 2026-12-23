import type { Agent } from "../types.js";
import { AnthropicAgent, DEFAULT_MODEL } from "./anthropic.js";
import { createBaselineMock } from "./mock.js";

export const AGENT_NAMES = ["mock", "anthropic"] as const;

export function createAgent(name: string, opts: { model?: string } = {}): Agent {
  switch (name) {
    case "mock":
      return createBaselineMock();
    case "anthropic":
      return new AnthropicAgent({ model: opts.model ?? DEFAULT_MODEL });
    default:
      throw new Error(`Unknown agent "${name}". Available: ${AGENT_NAMES.join(", ")}`);
  }
}
