import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { parsePattern } from "./checks.js";
import type { Checks, TaskSet, TaskSpec } from "./types.js";

function fail(file: string, msg: string): never {
  throw new Error(`${file}: ${msg}`);
}

function strArray(file: string, v: unknown, what: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x)) {
    fail(file, `${what} must be an array of non-empty strings`);
  }
  return v as string[];
}

export function parseTaskSet(raw: unknown, file: string): TaskSet {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail(file, "task set must be a JSON object");
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" && o.name ? o.name : path.basename(file, path.extname(file));
  const docs = o.docs === undefined ? [] : strArray(file, o.docs, "docs");
  if (!Array.isArray(o.tasks) || o.tasks.length === 0) fail(file, "tasks must be a non-empty array");

  const seen = new Set<string>();
  const tasks: TaskSpec[] = o.tasks.map((t, i) => {
    const where = `tasks[${i}]`;
    if (typeof t !== "object" || t === null) fail(file, `${where} must be an object`);
    const r = t as Record<string, unknown>;
    if (typeof r.id !== "string" || !/^[\w.-]+$/.test(r.id)) fail(file, `${where}.id must match [A-Za-z0-9_.-]+`);
    if (seen.has(r.id)) fail(file, `duplicate task id "${r.id}"`);
    seen.add(r.id);
    if (typeof r.task !== "string" || !r.task.trim()) fail(file, `${where}.task must be a non-empty string`);

    const c = (r.checks ?? {}) as Record<string, unknown>;
    if (typeof c !== "object" || Array.isArray(c)) fail(file, `${where}.checks must be an object`);
    const checks: Checks = {};
    if (c.must_contain !== undefined) checks.must_contain = strArray(file, c.must_contain, `${where}.checks.must_contain`);
    if (c.must_not_contain !== undefined) checks.must_not_contain = strArray(file, c.must_not_contain, `${where}.checks.must_not_contain`);
    if (c.max_steps !== undefined) {
      if (!Number.isInteger(c.max_steps) || (c.max_steps as number) < 1) fail(file, `${where}.checks.max_steps must be a positive integer`);
      checks.max_steps = c.max_steps as number;
    }
    if (!checks.must_contain?.length && !checks.must_not_contain?.length && checks.max_steps === undefined) {
      fail(file, `${where} ("${r.id}") needs at least one check`);
    }
    try {
      [...(checks.must_contain ?? []), ...(checks.must_not_contain ?? [])].forEach(parsePattern);
    } catch (e) {
      fail(file, `${where}: ${(e as Error).message}`);
    }

    let weight = 1;
    if (r.weight !== undefined) {
      if (typeof r.weight !== "number" || !(r.weight > 0)) fail(file, `${where}.weight must be a positive number`);
      weight = r.weight;
    }
    const taskDocs = r.docs === undefined ? undefined : strArray(file, r.docs, `${where}.docs`);
    if (!taskDocs && docs.length === 0) fail(file, `${where} has no docs (set "docs" on the task set or the task)`);
    return { id: r.id, task: r.task.trim(), docs: taskDocs, checks, weight };
  });

  return { name, file, baseDir: path.dirname(file), docs, tasks };
}

/** Load a single task-set JSON file, or every *.json in a directory. */
export async function loadTaskSets(target: string): Promise<TaskSet[]> {
  const abs = path.resolve(target);
  let st;
  try {
    st = await stat(abs);
  } catch {
    throw new Error(`Task path not found: ${target}`);
  }
  const files = st.isDirectory()
    ? (await readdir(abs)).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(abs, f))
    : [abs];
  if (files.length === 0) throw new Error(`No .json task sets found in ${target}`);
  const sets: TaskSet[] = [];
  for (const f of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(f, "utf8"));
    } catch (e) {
      throw new Error(`${f}: invalid JSON (${(e as Error).message})`);
    }
    sets.push(parseTaskSet(raw, f));
  }
  return sets;
}
