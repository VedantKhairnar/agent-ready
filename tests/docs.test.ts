import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { extractHtml, extractMarkdown, loadDocs } from "../src/docs.js";
import { tempDir, writeFiles } from "./helpers.js";

test("extractHtml strips scripts/styles, keeps code blocks and decodes entities", () => {
  const html = `<html><head><title>My &amp; Page</title><style>.x{}</style></head>
  <body><script>alert(1)</script><h1>Hello</h1><p>Use the <code>token</code> &lt;here&gt;.</p>
  <pre>curl -H "Authorization: Bearer &lt;token&gt;" https://x.test</pre></body></html>`;
  const ex = extractHtml(html);
  assert.equal(ex.title, "My & Page");
  assert.ok(!ex.text.includes("alert(1)"));
  assert.ok(!ex.text.includes(".x{}"));
  assert.ok(ex.text.includes("# Hello"));
  assert.ok(ex.text.includes("Use the token <here>."));
  assert.deepEqual(ex.codeBlocks, ['curl -H "Authorization: Bearer <token>" https://x.test']);
  assert.ok(ex.text.includes("```"));
});

test("extractMarkdown finds title and fenced code", () => {
  const md = "# Guide\n\ntext\n\n```bash\nnpm i\n```\n\nmore\n\n```\nnpm test\n```\n";
  const ex = extractMarkdown(md);
  assert.equal(ex.title, "Guide");
  assert.deepEqual(ex.codeBlocks, ["npm i", "npm test"]);
});

test("loadDocs reads a directory recursively with relative ids", async () => {
  const dir = await tempDir();
  await writeFiles(dir, {
    "docs/a.html": "<title>A</title><p>alpha</p>",
    "docs/sub/b.md": "# B\n\nbeta",
    "docs/ignore.png": "x",
  });
  const pages = await loadDocs(["docs"], dir);
  assert.deepEqual(pages.map((p) => p.id), ["docs/a.html", "docs/sub/b.md"]);
  assert.equal(pages[0]!.title, "A");
  assert.equal(pages[1]!.title, "B");
});

test("loadDocs errors clearly on missing sources", async () => {
  const dir = await tempDir();
  await assert.rejects(loadDocs(["nope"], dir), /Docs source not found/);
});

test("loadDocs fetches http(s) URLs", async () => {
  const server = createServer((_req, res) => {
    res.setHeader("content-type", "text/html");
    res.end("<title>Remote</title><h1>Remote docs</h1><pre>GET /ping</pre>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/docs`;
    const pages = await loadDocs([url], process.cwd());
    assert.equal(pages[0]!.id, url);
    assert.equal(pages[0]!.title, "Remote");
    assert.deepEqual(pages[0]!.codeBlocks, ["GET /ping"]);
  } finally {
    server.close();
  }
});
