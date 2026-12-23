export interface Checks {
  /** Regexes (strings) that must match the final answer. */
  must_contain?: string[];
  /** Regexes (strings) that must NOT match the final answer. */
  must_not_contain?: string[];
  /** The agent must finish within this many steps. */
  max_steps?: number;
}

export interface TaskSpec {
  id: string;
  task: string;
  /** Overrides the task set's docs. */
  docs?: string[];
  checks: Checks;
  /** Relative importance in the readiness score. Default 1. */
  weight?: number;
}

export interface TaskSet {
  name: string;
  file: string;
  /** Directory used to resolve relative doc paths. */
  baseDir: string;
  docs: string[];
  tasks: TaskSpec[];
}

export interface DocPage {
  id: string;
  title: string;
  text: string;
  codeBlocks: string[];
}

export interface AgentInput {
  task: string;
  docs: DocPage[];
  maxSteps: number;
}

export interface AgentResult {
  finalAnswer: string;
  /** Number of agent steps (model turns / tool calls) used. */
  steps: number;
  tokens?: { input: number; output: number };
  trace?: string[];
  error?: string;
}

export interface Agent {
  name: string;
  model?: string;
  run(input: AgentInput): Promise<AgentResult>;
}

export type CheckType = "must_contain" | "must_not_contain" | "max_steps";

export interface CheckResult {
  type: CheckType;
  pattern: string;
  passed: boolean;
  reason?: string;
}

export interface RunRecord {
  runId: string;
  taskSet: string;
  taskId: string;
  run: number;
  agent: string;
  model?: string;
  weight: number;
  steps: number;
  tokens?: { input: number; output: number };
  finalAnswer: string;
  passed: boolean;
  checks: CheckResult[];
  failureReason: string | null;
  failureReasons: string[];
  error?: string;
  durationMs: number;
}

export interface RunMeta {
  version: string;
  agent: string;
  model?: string;
  runsPerTask: number;
  startedAt: string;
  finishedAt: string;
  taskSets: string[];
}
