// Certificate Transparency and Common Crawl as sources for a website: answered by stand-ins only, never the real services.

import test from "node:test";
import assert from "node:assert/strict";
import { certificateNames, certificateHosts, archiveSections, archivedInterior, walledOff, young, captureDate } from "../src/sources.js";
import { Fetcher } from "../src/fetcher.js";
import { sectionOf } from "../src/html.js";
import { siteViews } from "../src/views.js";
import { runScan } from "../src/scan.js";
import * as store from "../src/store.js";
import { addressId } from "../src/address.js";
import { env, fakeFetch, d1, r2 } from "./fakes.js";

const UA = "cyberspace-crawler/1.0";
const CT = (domain) => `https://crt.sh/?q=${encodeURIComponent("%." + domain)}&output=json&exclude=expired&deduplicate=Y`;
const COLLINFO = "https://index.commoncrawl.org/collinfo.json";
const crawls = [
  { id: "CC-MAIN-2026-40", "cdx-api": "https://index.commoncrawl.org/CC-MAIN-2026-40-index" },
  { id: "CC-MAIN-2026-33", "cdx-api": "https://index.commoncrawl.org/CC-MAIN-2026-33-index" },
  { id: "CC-MAIN-2026-26", "cdx-api": "https://index.commoncrawl.org/CC-MAIN-2026-26-index" },
];
const cdx = (lines) => lines.map((l) => JSON.stringify(l)).join("\n");
const capture = (path, timestamp, host = "wall.is") => ({ url: `https://${host}${path}`, timestamp });
/** A fetch that answers the index of a crawl whatever the query says, and everything else from `routes`. */
function withIndex(routes, answers) {
  const base = fakeFetch(routes), calls = base.calls;
  const fn = async (url, init) => {
    const hit = Object.entries(answers).find(([prefix]) => url.startsWith(`${prefix}?`));
    if (!hit) return base(url, init);
    calls.push({ url, headers: init?.headers ?? {} });
    return new Response(hit[1].body, { status: hit[1].status ?? 200 });
  };
  fn.calls = calls;
  return fn;
}
const fetcherOf = (fetchImpl, budget = 50) => new Fetcher({ db: d1(), bucket: r2(), userAgent: UA, budget, fetchImpl, pause: 0 });

test("certificate names: those under the domain, wildcards folded, sorted, nothing foreign; a cut-off answer is read to its last certificate", () => {
  const list = [
    { name_value: "wall.is\nwww.wall.is" }, { name_value: "*.shop.wall.is\nWALL.IS" }, { name_value: "other.example\nevilwall.is\nmail.wall.is" }, { name_value: null }, 7,
  ];
  assert.deepEqual(certificateNames(JSON.stringify(list), "wall.is"), ["mail.wall.is", "shop.wall.is", "wall.is", "www.wall.is"]);
  const cut = JSON.stringify(list.slice(0, 2)).slice(0, -12);
  assert.deepEqual(certificateNames(cut, "wall.is"), ["wall.is", "www.wall.is"]);
  assert.equal(certificateNames("<html>", "wall.is"), null);
  assert.equal(certificateNames('{"a":1}', "wall.is"), null);
});

test("certificate hosts: one request, the hostnames kept to a cap, an unusable answer is nothing", async () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ name_value: `h${String(i).padStart(3, "0")}.wall.is` }));
  const f = fakeFetch({ [CT("wall.is")]: { body: many }, [CT("none.is")]: { status: 502, body: "bad gateway" }, [CT("junk.is")]: { body: "not json" } });
  const found = await certificateHosts(fetcherOf(f), "wall.is");
  assert.equal(found.total, 300);
  assert.equal(found.hosts.length, 200);
  assert.equal(found.hosts[0], "h000.wall.is");
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].headers["user-agent"], UA, "the honest user agent is sent");
  assert.equal(await certificateHosts(fetcherOf(f), "none.is"), null);
  assert.equal(await certificateHosts(fetcherOf(f), "junk.is"), null);
});

test("archive sections: this host's pages by section, newest capture, three samples, repeats and other hosts left out", () => {
  const text = cdx([capture("/frettir/1", "20260901120000"), capture("/frettir/2", "20261001120000"), capture("/frettir/3", "20260801000000"), capture("/frettir/4", "20260801000000"),
    capture("/frettir/1", "20260905000000"), capture("/uppskriftir/a?x=1", "20260902000000"), capture("/", "20260901000000"), capture("/x", "20260901000000", "evil.is"), capture("/w", "20260901000000", "www.wall.is")]) + "\nnot json\n";
  const r = archiveSections(text, "wall.is", sectionOf, "CC-MAIN-2026-40");
  assert.equal(r.urls, 7);
  assert.deepEqual(Object.keys(r.sections).sort(), ["", "frettir", "uppskriftir", "w"]);
  assert.deepEqual(r.sections.frettir, { urls: 4, newest: "2026-10-01", samples: ["/frettir/1", "/frettir/2", "/frettir/3"], archived: "CC-MAIN-2026-40" });
  assert.deepEqual(r.sections.uppskriftir.samples, ["/uppskriftir/a?x=1"]);
  assert.equal(captureDate("20261001120000"), "2026-10-01");
  assert.equal(captureDate("x"), null);
});

test("archived interior: the newest crawl with captures answers, at most two crawls are tried, three requests at most", async () => {
  const f = withIndex({ [COLLINFO]: { body: crawls } }, {
    "https://index.commoncrawl.org/CC-MAIN-2026-40-index": { status: 404, body: '{"message":"No Captures found"}' },
    "https://index.commoncrawl.org/CC-MAIN-2026-33-index": { body: cdx([capture("/a/1", "20260810000000")]) },
    "https://index.commoncrawl.org/CC-MAIN-2026-26-index": { body: cdx([capture("/never", "20260610000000")]) },
  });
  const r = await archivedInterior(fetcherOf(f), "wall.is", sectionOf);
  assert.equal(r.crawl, "CC-MAIN-2026-33");
  assert.deepEqual(Object.keys(r.sections), ["a"]);
  assert.equal(f.calls.length, 3);
  const query = new URL(f.calls[1].url).searchParams;
  assert.equal(query.get("url"), "wall.is/*");
  assert.deepEqual(query.getAll("filter"), ["=status:200", "=mime:text/html"]);
  const none = withIndex({ [COLLINFO]: { body: crawls } }, {});
  assert.equal(await archivedInterior(fetcherOf(none), "wall.is", sectionOf), null);
  assert.equal(await archivedInterior(fetcherOf(fakeFetch({})), "wall.is", sectionOf), null, "no list of crawls, nothing");
});

test("walled off: robots.txt or a refusing server, not an error or a missing page; a lookup is young for its days", () => {
  for (const s of ["disallowed", 401, 403, 451]) assert.equal(walledOff(s), true, String(s));
  for (const s of [200, 404, 500, 0, 301]) assert.equal(walledOff(s), false, String(s));
  const now = Date.parse("2026-12-02T00:00:00Z");
  assert.equal(young("2026-11-30T00:00:00Z", 7, now), true);
  assert.equal(young("2026-11-01T00:00:00Z", 7, now), false);
  assert.equal(young(undefined, 7, now), false);
  assert.equal(young("2027-01-01T00:00:00Z", 7, now), false, "a time in the future is not trusted");
});

/** Everything a scan of wall.is needs: robots.txt that keeps the crawler out, CT, and Common Crawl's answers. */
const wallRoutes = () => ({
  "https://wall.is/robots.txt": { body: "User-agent: *\nDisallow: /" },
  [CT("wall.is")]: { body: [{ name_value: "wall.is\nwww.wall.is\nshop.wall.is" }] },
  [COLLINFO]: { body: crawls },
});
const wallIndex = { "https://index.commoncrawl.org/CC-MAIN-2026-40-index": { body: cdx([capture("/frettir/1", "20260901000000"), capture("/frettir/2", "20260902000000"), capture("/vorur/a", "20260903000000")]) } };

test("web scan: a site that keeps the crawler out shows Common Crawl's interior, marked with its crawl, and its pages are not asked for", async () => {
  const e = env();
  const id = await addressId("https://wall.is");
  await store.addAddress(e.DB, { id, url: "https://wall.is", kind: "web" });
  const f = withIndex(wallRoutes(), wallIndex);
  const r = await runScan(e, { id, reason: "admin" }, { fetchImpl: f });
  assert.equal(r.source, "inferred");
  const site = JSON.parse(e.SPACE.objects.get(`space/${id}/raw/site.json`));
  assert.equal(site.archive.crawl, "CC-MAIN-2026-40");
  assert.deepEqual(Object.keys(site.sections).sort(), ["frettir", "vorur"]);
  assert.equal(site.sections.frettir.archived, "CC-MAIN-2026-40");
  assert.equal(site.sections.frettir.urls, 2);
  assert.equal(site.ct.total, 3);
  assert.deepEqual(site.ct.hosts, ["shop.wall.is", "wall.is", "www.wall.is"]);
  assert.equal(f.calls.some((c) => c.url.startsWith("https://wall.is/") && !c.url.endsWith("/robots.txt")), false, "not one page of the site was asked for");
  assert.equal((await store.address(e.DB, id)).needs_ai, 1, "the new interior is for the AI step to read");
  const index = JSON.parse(e.SPACE.objects.get(`space/${id}/index.json`));
  assert.equal(index.changed, 1);
});

test("web scan: Common Crawl is asked once a month and Certificate Transparency once a week, however often the site is scanned", async () => {
  const e = env();
  const id = await addressId("https://wall.is");
  await store.addAddress(e.DB, { id, url: "https://wall.is", kind: "web" });
  const first = withIndex(wallRoutes(), wallIndex);
  await runScan(e, { id, reason: "admin" }, { fetchImpl: first });
  const second = withIndex(wallRoutes(), wallIndex);
  await runScan(e, { id, reason: "admin" }, { fetchImpl: second });
  const hosts = (f) => f.calls.map((c) => new URL(c.url).host);
  assert.ok(hosts(first).includes("crt.sh") && hosts(first).includes("index.commoncrawl.org"));
  assert.equal(hosts(second).includes("crt.sh"), false, "the week's answer is kept");
  assert.equal(hosts(second).includes("index.commoncrawl.org"), false, "the month's answer is kept");
  const site = JSON.parse(e.SPACE.objects.get(`space/${id}/raw/site.json`));
  assert.equal(site.archive.crawl, "CC-MAIN-2026-40", "and still shown");
  assert.equal(site.ct.total, 3);
  assert.equal((await store.address(e.DB, id)).needs_ai, 1, "the AI step has not run yet");
  // Aged past their days, both are asked again.
  const old = JSON.parse(e.SPACE.objects.get(`space/${id}/raw/site.json`));
  old.ct.at = "2020-01-01T00:00:00Z";
  old.archive.at = "2020-01-01T00:00:00Z";
  e.SPACE.objects.set(`space/${id}/raw/site.json`, JSON.stringify(old));
  const third = withIndex(wallRoutes(), wallIndex);
  await runScan(e, { id, reason: "admin" }, { fetchImpl: third });
  assert.ok(hosts(third).includes("crt.sh") && hosts(third).includes("index.commoncrawl.org"));
});

test("web scan: a site that welcomes the crawler asks Common Crawl nothing, but its certificates are still read", async () => {
  const e = env();
  const id = await addressId("https://open.is");
  await store.addAddress(e.DB, { id, url: "https://open.is", kind: "web" });
  const f = fakeFetch({
    "https://open.is/": { body: `<html><title>Open</title><body><a href="/frettir/1">x</a></body></html>` },
    "https://open.is/frettir/1": { body: "<html><title>F</title><main><p>texti</p></main></html>" },
    [CT("open.is")]: { body: [{ name_value: "open.is" }] },
  });
  await runScan(e, { id, reason: "admin" }, { fetchImpl: f });
  assert.equal(f.calls.some((c) => c.url.includes("commoncrawl")), false);
  const site = JSON.parse(e.SPACE.objects.get(`space/${id}/raw/site.json`));
  assert.equal(site.archive, null);
  assert.deepEqual(site.ct.hosts, ["open.is"]);
});

test("web scan: a failing Certificate Transparency leaves the older answer, and the scan still succeeds", async () => {
  const e = env();
  const id = await addressId("https://open.is");
  await store.addAddress(e.DB, { id, url: "https://open.is", kind: "web" });
  const routes = { "https://open.is/": { body: "<html><title>Open</title></html>" } };
  await store.putJson(e.SPACE, `space/${id}/raw/site.json`, { sections: {}, ct: { at: "2020-01-01T00:00:00Z", total: 1, hosts: ["old.open.is"] } });
  const r = await runScan(e, { id, reason: "admin" }, { fetchImpl: fakeFetch({ ...routes, [CT("open.is")]: { status: 503, body: "busy" } }) });
  assert.equal(r.source, "inferred");
  assert.deepEqual(JSON.parse(e.SPACE.objects.get(`space/${id}/raw/site.json`)).ct.hosts, ["old.open.is"]);
});

test("views: the interior from an archive and the hostnames are said, and marked on the sections they came from", () => {
  const site = {
    origin: "https://wall.is", observedAt: "2026-12-02", sitemap: { urls: 0 }, ct: { total: 3, hosts: ["shop.wall.is", "wall.is"] },
    archive: { crawl: "CC-MAIN-2026-40", at: "2026-12-02T00:00:00Z", urls: 3 },
    sections: { frettir: { urls: 2, samples: ["/frettir/1"], archived: "CC-MAIN-2026-40" } },
  };
  const classes = { frettir: { function: "news", family: "content", audience: ["consumers"], interaction: "read", data_sensitivity: "none", lifecycle: "live_feed", topics: [], name_en: "News", summary_en: "News.", confidence: 0.4, evidence: "urls_only" } };
  const files = siteViews({ site, classes, pages: [], label: "Wall", front: null });
  const root = files["area.json"].entities[0];
  assert.match(root.details, /keeps the crawler out.*CC-MAIN-2026-40 saw \(3 pages\)/);
  assert.match(root.details, /3 hostnames/);
  assert.deepEqual(root["x-zazzcat.com-hostnames"], ["shop.wall.is", "wall.is"]);
  assert.equal(root["x-zazzcat.com-archive"].crawl, "CC-MAIN-2026-40");
  assert.equal(files["frettir/area.json"].entities[0]["x-zazzcat.com-archivedFrom"], "CC-MAIN-2026-40");
  const plain = siteViews({ site: { ...site, archive: null, ct: null, sections: { frettir: { urls: 2, samples: [] } } }, classes, pages: [], label: "Wall", front: null });
  assert.doesNotMatch(plain["area.json"].entities[0].details, /Common Crawl|Certificate/);
  assert.equal("x-zazzcat.com-archive" in JSON.parse(JSON.stringify(plain["area.json"].entities[0])), false);
});
