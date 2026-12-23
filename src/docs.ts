import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { DocPage } from "./types.js";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, "");
}

function tidy(s: string): string {
  return s
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const CODE_MARK = (i: number) => `\u0000CODE${i}\u0000`;

export interface Extracted {
  title: string;
  text: string;
  codeBlocks: string[];
}

/** Minimal HTML to text. Keeps <pre> blocks verbatim as fenced code. */
export function extractHtml(html: string, fallbackTitle = "Untitled"): Extracted {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const rawTitle = titleMatch?.[1] ?? h1Match?.[1] ?? fallbackTitle;
  const title = tidy(decodeEntities(stripTags(rawTitle))) || fallbackTitle;

  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, "");

  const codeBlocks: string[] = [];
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const code = decodeEntities(stripTags(inner)).replace(/^\n+/, "").replace(/\s+$/, "");
    codeBlocks.push(code);
    return `\n${CODE_MARK(codeBlocks.length - 1)}\n`;
  });

  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|table|section|article|header|footer|nav|main|blockquote)>/gi, "\n")
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, n: string) => `\n${"#".repeat(Number(n))} `);

  let text = tidy(decodeEntities(stripTags(s)));
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => `\`\`\`\n${codeBlocks[Number(i)]}\n\`\`\``);
  return { title, text, codeBlocks };
}

export function extractMarkdown(md: string, fallbackTitle = "Untitled"): Extracted {
  const codeBlocks: string[] = [];
  const re = /^```[^\n]*\n([\s\S]*?)^```/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) codeBlocks.push(m[1]!.replace(/\s+$/, ""));
  const h = /^#\s+(.+)$/m.exec(md);
  return { title: h?.[1]?.trim() ?? fallbackTitle, text: md.trim(), codeBlocks };
}

function extractPlain(text: string, fallbackTitle: string): Extracted {
  return { title: fallbackTitle, text: text.trim(), codeBlocks: [] };
}

function isUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

const DOC_EXT = new Set([".html", ".htm", ".md", ".markdown", ".txt"]);

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (DOC_EXT.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

function parseByExt(content: string, ext: string, fallbackTitle: string): Extracted {
  if (ext === ".html" || ext === ".htm") return extractHtml(content, fallbackTitle);
  if (ext === ".md" || ext === ".markdown") return extractMarkdown(content, fallbackTitle);
  return extractPlain(content, fallbackTitle);
}

export interface LoadDocsOptions {
  fetchImpl?: typeof fetch;
}

/**
 * Load docs from local files/directories (resolved against baseDir) and
 * http(s) URLs. Page ids are baseDir-relative posix paths or the URL.
 */
export async function loadDocs(sources: string[], baseDir: string, opts: LoadDocsOptions = {}): Promise<DocPage[]> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const pages = new Map<string, DocPage>();
  for (const src of sources) {
    if (isUrl(src)) {
      const res = await fetchFn(src);
      if (!res.ok) throw new Error(`Failed to fetch docs ${src}: HTTP ${res.status}`);
      const body = await res.text();
      const type = res.headers.get("content-type") ?? "";
      const looksHtml = /html/i.test(type) || /<\s*(html|body|h1|p)\b/i.test(body.slice(0, 2000));
      const ex = looksHtml ? extractHtml(body, src) : extractPlain(body, src);
      pages.set(src, { id: src, ...ex });
      continue;
    }
    const abs = path.resolve(baseDir, src);
    let st;
    try {
      st = await stat(abs);
    } catch {
      throw new Error(`Docs source not found: ${src} (resolved to ${abs})`);
    }
    const files = st.isDirectory() ? await walk(abs) : [abs];
    for (const f of files) {
      const id = path.relative(baseDir, f).split(path.sep).join("/");
      if (pages.has(id)) continue;
      const content = await readFile(f, "utf8");
      const ex = parseByExt(content, path.extname(f).toLowerCase(), path.basename(f));
      pages.set(id, { id, ...ex });
    }
  }
  if (pages.size === 0) throw new Error(`No docs pages found in: ${sources.join(", ")}`);
  return [...pages.values()];
}
