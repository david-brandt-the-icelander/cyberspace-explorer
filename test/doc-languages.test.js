// Doc comments of JavaScript, Rust and Python: the page finds and reads them as the generator extracts them for a bundle
// (the same fixtures and expected lines are used by crates/zspace/tests/bundle.rs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
const docs = new Function(`${page.match(/\/\/ <doc-comments>[\s\S]*?\/\/ <\/doc-comments>/)[0]}\n; return { docCommentIn, docLinesOf, docLang, parseDocFor };`)();
const dir = new URL("./fixtures/doc-langs/", import.meta.url);
const expected = JSON.parse(await readFile(new URL("expected.json", dir), "utf8"));
const plain = (v) => JSON.parse(JSON.stringify(v));

test("the lines the page finds are the lines the generator extracts", async () => {
  for (const { file, symbol, lines } of expected) {
    const lang = docs.docLang(file);
    const got = lang && lang !== "xml" ? docs.docLinesOf(await readFile(new URL(file, dir), "utf8"), symbol, lang) : null;
    assert.equal(got, lines, `${file} ${symbol}`);
  }
});

test("a language is told by the file's extension, and C-family files keep the XML reader", () => {
  assert.equal(docs.docLang("a/b.js"), "js");
  assert.equal(docs.docLang("a/b.tsx"), "js");
  assert.equal(docs.docLang("a/b.rs"), "rust");
  assert.equal(docs.docLang("a/b.PY"), "python");
  assert.equal(docs.docLang("a/b.cs"), "xml");
  assert.equal(docs.docLang("a/b.json"), null);
  assert.equal(docs.docLang("Makefile"), null);
});

test("JSDoc reads as summary, remarks, parameters, returns and throws", async () => {
  const d = plain(docs.docCommentIn(await readFile(new URL("sample.js", dir), "utf8"), "signInUrl", "sample.js"));
  assert.deepEqual(d, { summary: "Signs in.", remarks: "Goes to the server, then back.", returns: "the URL", params: [["back", "where to return"], ["priv", "include private"]], throws: [["Error", "when there is no server"]] });
});

test("Rust doc comments lose their Markdown and keep their Errors section", async () => {
  const d = plain(docs.docCommentIn(await readFile(new URL("sample.rs", dir), "utf8"), "read", "sample.rs"));
  assert.deepEqual(d, { summary: "Reads a zspace.", remarks: "Longer text with a link.", returns: "", params: [], throws: [["Errors", "When the file is missing."]] });
});

test("a Python docstring reads its reST fields", async () => {
  const d = plain(docs.docCommentIn(await readFile(new URL("sample.py", dir), "utf8"), "place", "sample.py"));
  assert.deepEqual(d, { summary: "Places an order.", remarks: "Longer text.", returns: "nothing", params: [["n", "how many"]], throws: [["ValueError", "when n < 1"]] });
});

test("a bundle's lines are read by the language of their file, and an unknown file reads none", () => {
  assert.equal(docs.parseDocFor("<summary>Xml.</summary>", "a.cs").summary, "Xml.");
  assert.equal(docs.parseDocFor("One line.", "a.js").summary, "One line.");
  assert.equal(docs.parseDocFor("One line.", "a.txt"), null);
  assert.equal(docs.parseDocFor("<summary>Xml.</summary>", "a.js").summary, "<summary>Xml.</summary>");
});

test("a comment with nothing in it is no comment", () => {
  assert.equal(docs.docCommentIn("/** */\nfunction f() {}", "f", "a.js"), null);
  assert.equal(docs.docCommentIn("def f():\n    \"\"\"\"\"\"\n", "f", "a.py"), null);
});
