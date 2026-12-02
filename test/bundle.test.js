// The bundle functions of index.html (?bundle=): its pure block is run here, as test/space.test.js runs Cyberspace's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const block = html.match(/\/\* bundle-world:start \*\/([\s\S]*?)\/\* bundle-world:end \*\//);
assert.ok(block, "index.html has no bundle-world block");
const context = vm.createContext({ URL, URLSearchParams });
vm.runInContext(block[1], context);
const f = vm.runInContext("({ bundleUrl, parseBundle, pickZspace, bundleRelated, bundleQuery, bundleIdentity, addressQuery, sourceBlob, httpUrl, bundledComment, bundlePathOk, BUNDLE_ADDRESS })", context);
const plain = (v) => JSON.parse(JSON.stringify(v));

const fixture = JSON.parse(await readFile(new URL("./fixtures/bundle/bundle.json", import.meta.url), "utf8"));
const bad = (change, what) => { const d = structuredClone(fixture); change(d); assert.throws(() => f.parseBundle(d, "https://x.test/b/bundle.json"), what); };

test("a bundle's address is https, or http on this machine, and absolute", () => {
  assert.equal(f.bundleUrl("https://x.test/b/bundle.json#frag", "https://explorer.test/"), "https://x.test/b/bundle.json");
  assert.equal(f.bundleUrl("bundles/b.json", "https://explorer.test/app/"), "https://explorer.test/app/bundles/b.json");
  assert.equal(f.bundleUrl("http://localhost:8000/bundle.json", "https://explorer.test/"), "http://localhost:8000/bundle.json");
  assert.equal(f.bundleUrl("http://127.0.0.1/b.json", "https://explorer.test/"), "http://127.0.0.1/b.json");
  for (const raw of ["http://x.test/b.json", "file:///etc/passwd", "javascript:alert(1)", "data:application/json,{}", "ftp://x.test/b.json"]) assert.throws(() => f.bundleUrl(raw, "https://explorer.test/"), /https|URL/, raw);
  assert.throws(() => f.bundleUrl("http://[bad", "https://explorer.test/"), /isn't a URL/);
});

test("the checked-in bundle is read, with a hub and names", () => {
  const b = f.parseBundle(fixture, "https://x.test/b/bundle.json");
  assert.equal(b.name, "Crumb systems");
  assert.equal(b.default, "hub");
  assert.deepEqual(plain(b.zspaces.map((z) => z.id)), ["hub", "api"]);
  assert.equal(b.zspaces[1].name, "Crumb API");
  assert.equal(b.zspaces[0].entry, "hub/zspace.json");
  assert.equal(b.zspaces[0].docComments, "hub/doc-comments.json");
  assert.equal(b.zspaces[1].docComments, null);
  assert.equal(b.builtAt, fixture.builtAt);
});

test("the first zspace is the hub when none is named, and names default to ids", () => {
  const b = f.parseBundle({ bundle: 1, zspaces: [{ id: "a.b", entry: "a/z.json", paths: ["a/z.json"] }, { id: "c", entry: "c/z.json", paths: ["c/z.json"] }] }, "https://x.test/b.json");
  assert.equal(b.default, "a.b");
  assert.equal(b.zspaces[0].name, "a.b");
  assert.equal(b.name, "Bundle");
});

test("a bundle that is wrong is refused with a sentence", () => {
  bad((d) => (d.bundle = 2), /version 2/);
  bad((d) => delete d.bundle, /version \?/);
  bad((d) => (d.zspaces = []), /no zspaces/);
  bad((d) => (d.zspaces = "x"), /no zspaces/);
  bad((d) => (d.default = "nope"), /default zspace nope/);
  bad((d) => (d.zspaces[1].id = "hub"), /used twice/);
  bad((d) => (d.zspaces[0].id = "a/b"), /no valid id/);
  bad((d) => (d.zspaces[0].id = "__proto__"), /no valid id/);
  bad((d) => (d.zspaces[0].entry = "hub/other.json"), /isn't among its paths/);
  for (const path of ["/etc/passwd", "../x.json", "hub/../../x.json", "https://evil.test/x.json", "a\\b.json", "hub//x.json", "./x.json", ""]) {
    bad((d) => { d.zspaces[0].paths.push(path); }, /isn't a path below the bundle/);
  }
  bad((d) => (d.zspaces[0].docComments = "../doc.json"), /isn't a path below/);
  assert.throws(() => f.parseBundle(null, "u"), /isn't a JSON object/);
  assert.throws(() => f.parseBundle([], "u"), /isn't a JSON object/);
});

test("a zspace is picked by id, or the hub, or refused naming the ids", () => {
  const b = f.parseBundle(fixture, "https://x.test/b/bundle.json");
  assert.equal(f.pickZspace(b, null).id, "hub");
  assert.equal(f.pickZspace(b, "").id, "hub");
  assert.equal(f.pickZspace(b, "api").id, "api");
  assert.throws(() => f.pickZspace(b, "zzz"), /no zspace "zzz".*hub, api/);
  assert.throws(() => f.pickZspace(b, "__proto__"), /no zspace/);
});

test("a bundle's queries and identities round-trip, and a repository's address still does", () => {
  const url = "https://x.test/b/bundle.json?v=1&a=b";
  assert.equal(new URLSearchParams(f.bundleQuery(url, "api")).get("bundle"), url);
  assert.equal(new URLSearchParams(f.bundleQuery(url, "api")).get("space"), "api");
  assert.equal(f.bundleQuery(url, null), `?bundle=${encodeURIComponent(url)}`);
  const id = f.bundleIdentity(url, "api");
  assert.ok(id.startsWith(f.BUNDLE_ADDRESS));
  assert.equal(f.addressQuery(id), f.bundleQuery(url, "api"));
  const repo = "https://github.com/o/r/tree/main/x";
  assert.equal(new URLSearchParams(f.addressQuery(repo)).get("url"), repo);
  assert.equal(new URLSearchParams(f.addressQuery(repo)).get("bundle"), null);
  assert.equal(f.addressQuery("workspace:").startsWith("?url="), true);
});

test("source links come from the zspace's own source, and only for repositories", () => {
  const b = f.sourceBlob;
  assert.equal(b("https://github.com/o/r", "src/a b.cs"), "https://github.com/o/r/blob/HEAD/src/a%20b.cs");
  assert.equal(b("https://github.com/o/r/tree/main/api", "./x/y.cs"), "https://github.com/o/r/blob/main/x/y.cs");
  assert.equal(b("https://github.com/o/r.git", "x"), "https://github.com/o/r/blob/HEAD/x");
  assert.equal(b("https://www.github.com/o/r", "."), "https://github.com/o/r");
  assert.equal(b("https://gitlab.com/g/s/p", "a/b.cs"), "https://gitlab.com/g/s/p/-/blob/HEAD/a/b.cs");
  assert.equal(b("https://gitlab.com/g/p/-/tree/dev/sub", "a.cs"), "https://gitlab.com/g/p/-/blob/dev/a.cs");
  assert.equal(b("https://example.com", "a.cs"), null, "a website has no file to open");
  assert.equal(b("https://github.com/o", "a.cs"), null);
  for (const source of ["javascript:alert(1)", "ftp://github.com/o/r", "not a url", "", "data:text/html,x"]) assert.equal(b(source, "a.cs"), null, source);
  assert.equal(b(undefined, "a.cs"), null);
});

test("only http(s) addresses become links", () => {
  assert.equal(f.httpUrl("https://github.com/o/r"), "https://github.com/o/r");
  assert.equal(f.httpUrl("http://x.test"), "http://x.test/");
  for (const t of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "//x.test", "x", ""]) assert.equal(f.httpUrl(t), null, t);
});

test("a bundle's doc comments are looked up by path and symbol, and never by inherited names", () => {
  const data = JSON.parse(JSON.stringify({ "api/Orders.cs": { "Orders.CreateOrder": " <summary>x</summary>" } }));
  assert.equal(f.bundledComment(data, "api/Orders.cs", "Orders.CreateOrder"), " <summary>x</summary>");
  assert.equal(f.bundledComment(data, "./api/Orders.cs", "Orders.CreateOrder"), " <summary>x</summary>");
  assert.equal(f.bundledComment(data, "api/Orders.cs", "Other"), null);
  assert.equal(f.bundledComment(data, "api/None.cs", "Orders.CreateOrder"), null);
  assert.equal(f.bundledComment(data, "constructor", "name"), null);
  assert.equal(f.bundledComment(data, "api/Orders.cs", "toString"), null);
  assert.equal(f.bundledComment(null, "a", "b"), null);
  assert.equal(f.bundledComment({ a: { b: 3 } }, "a", "b"), null);
});

test("the doc comments of the fixture are those the page parses", async () => {
  const text = JSON.parse(await readFile(new URL("./fixtures/bundle/hub/doc-comments.json", import.meta.url), "utf8"));
  const raw = f.bundledComment(text, "api/Orders.cs", "Orders.CreateOrder");
  const page = vm.createContext({});
  const docs = html.match(/\/\/ <doc-comments>([\s\S]*?)\/\/ <\/doc-comments>/)[1];
  vm.runInContext(docs, page);
  const parsed = plain(vm.runInContext("parseDoc", page)(raw));
  assert.equal(parsed.summary, "Stores an order and charges the card.");
  assert.equal(parsed.returns, "The stored order.");
  assert.deepEqual(parsed.params, [["cart", "What the customer chose, and the pickup time."]]);
  assert.deepEqual(parsed.throws, [["CardDeclined", "The card was refused."]]);
});

test("a related entry that names a zspace of the bundle is a link to it; any other names none", () => {
  const b = f.parseBundle(fixture, "https://x.test/b/bundle.json");
  const ids = b.zspaces.map((z) => z.id), other = ids.find((i) => i !== ids[0]);
  assert.deepEqual(plain(f.bundleRelated([{ zspace: `#${other}`, relation: "service" }], b, ids[0])), [{ id: other, relation: "service" }]);
  assert.deepEqual(plain(f.bundleRelated([{ zspace: `.#${other}` }, { zspace: `#${other}`, relation: "sibling" }], b, ids[0])), [{ id: other, relation: "other" }]);
  for (const r of [{ zspace: `#${ids[0]}` }, { zspace: "#nothing" }, { zspace: `api#${other}` }, { zspace: "#a/b" }, { location: "https://x.test/z.json" }, { zspace: 3 }, null]) assert.deepEqual(plain(f.bundleRelated([r], b, ids[0])), [], JSON.stringify(r));
  assert.deepEqual(plain(f.bundleRelated(undefined, b, ids[0])), []);
  assert.deepEqual(plain(f.bundleRelated("#api", b, ids[0])), []);
});
