// The AI step with a stand-in for Claude: what is sent, what is not, what is reused, and the views written from the readings.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAi, boilerplate, sectionInput, SECTION_SCHEMA, REPO_SCHEMA, FUNCTIONS } from "../src/ai.js";
import { siteViews, repoViews, providerOf } from "../src/views.js";
import { runScan } from "../src/scan.js";
import * as store from "../src/store.js";
import { addressId } from "../src/address.js";
import { env, fakeFetch } from "./fakes.js";

/** A stand-in for Claude that answers from a table by section path, and records what it was asked. */
function fakeAsker(answers) {
  const asked = [];
  return {
    asked, model: "claude-haiku-5-5",
    async ask({ user, schema }) {
      const input = JSON.parse(user);
      asked.push(input);
      if (schema === REPO_SCHEMA) return { data: answers.repo };
      const a = answers[input.sectionPath];
      return a === "refuse" ? { declined: true, reason: "refused (cyber)" } : { data: a ?? { function: "other", audience: ["consumers"], interaction: "read", data_sensitivity: "none", lifecycle: "evergreen", topics: ["x"], name_en: "Other", summary_en: "Something.", confidence: 0.5 } };
    },
  };
}

const reading = (fn, extra = {}) => ({ function: fn, audience: ["consumers"], interaction: "read", data_sensitivity: "none", lifecycle: "evergreen", topics: ["Gift Ideas!", "gift ideas", "a", "b", "c", "d"], name_en: fn, summary_en: `A ${fn} section.`, confidence: 0.9, ...extra });

/** Seeds what a finished scan of a website leaves behind. */
async function seedSite(e, id, { noAi = [] } = {}) {
  const page = (url, title, text, loads = {}) => ({ url, title, h1: [title], description: null, text, loads, links: [], linksOut: {}, schemaTypes: [] });
  const menu = "Valmynd\nVörur\nUm okkur";
  const pages = {
    p0: page("https://shop.is/", "Shop", `${menu}\nVelkomin`, { "www.googletagmanager.com": ["script"] }),
    p1: page("https://shop.is/vorur/a", "Vara A", `${menu}\nGóð vara`, { "cdn.datocms-assets.com": ["image"] }),
    p2: page("https://shop.is/vorur/b", "Vara B", `${menu}\nÖnnur vara`, { "cdn.datocms-assets.com": ["image"] }),
    p3: page("https://shop.is/frettir/1", "Frétt", `${menu}\nNý verslun`),
    p4: page("https://shop.is/minar-sidur/x", "Mínar síður", `${menu}\nInnskráning`),
  };
  for (const [k, p] of Object.entries(pages)) await store.putJson(e.SPACE, `space/${id}/raw/pages/${k}.json`, p);
  await store.putJson(e.SPACE, `space/${id}/raw/site.json`, {
    origin: "https://shop.is", observedAt: "2026-11-19T12:00:00Z", sitemap: { urls: 40 },
    sections: {
      "": { urls: 1, samples: ["/"], read: ["p0"] }, vorur: { urls: 30, samples: ["/vorur/a", "/vorur/b"], read: ["p1", "p2"] },
      frettir: { urls: 8, samples: ["/frettir/1"], read: ["p3"] }, "minar-sidur": { urls: 1, samples: ["/minar-sidur/x"], read: ["p4"] },
    },
    dns: { A: ["1.2.3.4"], NS: ["ns01.t.is", "ns02.t.is"], MX: ["5 shop-is.mail.protection.outlook.com"] }, rdap: { registered: "2002-03-19", registrant: "Shop ehf." },
  });
  await store.putJson(e.SPACE, `space/${id}/index.json`, { kind: "web", url: "https://shop.is", source: "inferred", label: "Shop", paths: [], needsAi: 1, noAi });
  await store.addAddress(e.DB, { id, url: "https://shop.is", kind: "web" });
}

/** Validates a document the crawler writes against the standard's schema with Python's jsonschema, when it is installed; the entry document against the entry schema. */
function validates(doc, schema = "document.schema.json") {
  const dir = mkdtempSync(join(tmpdir(), "view-"));
  writeFileSync(join(dir, "v.json"), JSON.stringify(doc));
  const standard = new URL("../../docs/standard/", import.meta.url).pathname;
  const check = [
    "import json,sys",
    "from jsonschema import Draft202012Validator",
    "from referencing import Registry, Resource",
    "d=sys.argv[2]; e=json.load(open(d+'zspace.schema.json')); x=json.load(open(d+'document.schema.json')); t=json.load(open(d+sys.argv[3]))",
    "r=Registry().with_resources([(e['$id'],Resource.from_contents(e)),(x['$id'],Resource.from_contents(x))])",
    "Draft202012Validator(t,registry=r).validate(json.load(open(sys.argv[1])))",
  ].join("\n");
  try {
    execFileSync("python3", ["-I", "-c", check, join(dir, "v.json"), standard, schema], { stdio: "pipe" });
    return true;
  } catch (e) {
    if (/No module named '(jsonschema|referencing)'/.test(String(e.stderr))) return "skipped";
    throw new Error(String(e.stderr));
  }
}

test("boilerplate: lines on most pages are menus; the input cuts them and keeps three pages of 900 characters", () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({ url: `https://x.is/${i}`, text: `Menu\nFooter\nOwn text ${i}\n${String(i).repeat(2000)}` }));
  const common = boilerplate(pages);
  assert.ok(common.has("Menu") && common.has("Footer") && !common.has("Own text 1"));
  const input = sectionInput({ origin: "https://x.is" }, "frettir", { urls: 6, samples: ["/frettir/1"] }, pages, common);
  assert.equal(input.pages.length, 3);
  assert.ok(input.pages[0].text.startsWith("Own text 0"));
  assert.equal(input.pages[0].text.length, 900);
  assert.equal(input.sectionPath, "/frettir");
  assert.equal(boilerplate(pages.slice(0, 4)).size, 0, "too few pages to tell");
});

test("schemas: the reading's enums are the scheme's", () => {
  assert.deepEqual(SECTION_SCHEMA.properties.function.enum, Object.keys(FUNCTIONS));
  assert.equal(SECTION_SCHEMA.additionalProperties, false);
  assert.deepEqual(new Set(Object.values(FUNCTIONS)), new Set(["commerce", "service", "content", "corporate", "fine_print"]));
});

test("AI step on a website: each section read once, noAi never sent, a refusal skips one section, views written", async () => {
  const e = env();
  const id = await addressId("https://shop.is");
  await seedSite(e, id, { noAi: ["/minar-sidur"] });
  const asker = fakeAsker({ "/": reading("utility"), "/vorur": reading("catalog", { audience: ["consumers", "nobody"] }), "/frettir": "refuse" });
  const r = await runAi(e, id, { asker });
  assert.deepEqual(asker.asked.map((a) => a.sectionPath).sort(), ["/", "/frettir", "/vorur"]);
  assert.equal(asker.asked.some((a) => JSON.stringify(a).includes("Innskráning")), false, "the noAi section's text was never sent");
  assert.equal(asker.asked.find((a) => a.sectionPath === "/vorur").pages[0].text, "Góð vara", "menus are cut");
  assert.equal(r.declined, 1);
  const idx = JSON.parse(e.SPACE.objects.get(`space/${id}/index.json`));
  assert.deepEqual(idx.paths, ["area.json", "component.json", "deployment.json", "vorur/area.json", "zspace.json"]);
  const entry = JSON.parse(e.SPACE.objects.get(`space/${id}/files/zspace.json`));
  assert.deepEqual(entry.documents.map((d) => d.file), ["area.json", "component.json", "deployment.json", "vorur/area.json"]);
  assert.deepEqual([entry.zspace, entry.draft, entry.name, entry.noAi], [1, 6, "Shop", ["/minar-sidur"]]);
  assert.notEqual(validates(entry, "zspace.schema.json"), false);
  assert.equal(idx.needsAi, 0);
  assert.equal((await store.address(e.DB, id)).needs_ai, 0);
  const folder = JSON.parse(e.SPACE.objects.get(`space/${id}/files/vorur/area.json`)).entities[0];
  assert.equal(folder["x-zazzcat.com-function"], "catalog");
  assert.equal(folder["x-zazzcat.com-family"], "commerce");
  assert.deepEqual(folder["x-zazzcat.com-audience"], ["consumers"], "values outside the scheme are dropped");
  assert.deepEqual(folder["x-zazzcat.com-topics"], ["gift-ideas", "a", "b", "c", "d"], "tags tidied, deduplicated, at most five");
  const comp = JSON.parse(e.SPACE.objects.get(`space/${id}/files/component.json`));
  assert.ok(comp.components.some((c) => c.id === "zone-commerce"));
  assert.ok(comp.components.some((c) => c.name === "DatoCMS" && c.external));
  assert.ok(comp.relationships.some((x) => x.from === "section-vorur" && x.to === "ext-datocms"));

  const again = fakeAsker({ "/frettir": reading("news") });
  const r2 = await runAi(e, id, { asker: again });
  assert.deepEqual(again.asked.map((a) => a.sectionPath), ["/frettir"], "only the section without a reading is asked again");
  assert.equal(r2.reused, 2);
  assert.ok(JSON.parse(e.SPACE.objects.get(`space/${id}/index.json`)).paths.includes("frettir/area.json"));
});

test("AI step: the views it writes are documents of the zspace standard", async () => {
  const site = { origin: "https://shop.is", observedAt: "2026-11-19", sitemap: { urls: 3 }, sections: { vorur: { urls: 3, samples: ["/vorur/a"], read: [] } }, dns: { NS: ["ns1.t.is"], MX: ["10 mx.example.com"] } };
  const files = siteViews({ site, classes: { vorur: { ...reading("catalog"), family: "commerce", evidence: "pages" } }, pages: [{ url: "https://shop.is/vorur/a", loads: { "d.cloudfront.net": ["image"] } }], label: "Shop", front: null });
  assert.deepEqual(Object.keys(files).sort(), ["area.json", "component.json", "deployment.json", "vorur/area.json"]);
  for (const doc of Object.values(files)) assert.notEqual(validates(doc), false);
  const repo = repoViews({ repo: { url: "https://github.com/o/r", head: "abc1234", layout: { src: {}, "src/api": {} } }, data: { summary: "A service.", components: [{ id: "api", name: "API", folder: "src/api", responsibility: "Serves." }, { id: "ghost", name: "Ghost", folder: "nowhere", responsibility: "Made up." }], externals: [{ id: "pg", name: "PostgreSQL", responsibility: "Stores." }], relationships: [{ from: "api", to: "pg", description: "Queries." }, { from: "ghost", to: "pg", description: "x" }] }, label: "o/r" });
  const c = repo["component.json"];
  assert.deepEqual(c.components.map((x) => x.id), ["api", "ext-pg"], "a folder that doesn't exist is dropped");
  assert.deepEqual(Object.keys(repo).sort(), ["area.json", "component.json"]);
  assert.deepEqual(c.relationships, [{ from: "api", to: "ext-pg", kind: "depends-on", description: "Queries." }]);
  assert.notEqual(validates(c), false);
  assert.equal(providerOf("dxyz.cloudfront.net"), "Amazon Web Services");
  assert.equal(providerOf("img.example.co.uk"), "example.co.uk");
});

test("AI step on a repository without views, and a scan that queues it only when it may run", async () => {
  const e = env({ ANTHROPIC_API_KEY: "sk-test" });
  const id = await addressId("https://github.com/o/r");
  await store.addAddress(e.DB, { id, url: "https://github.com/o/r", kind: "git" });
  const R = "https://api.github.com/repos/o/r";
  const f = fakeFetch({
    [R]: { body: { default_branch: "main" } }, [`${R}/commits/main`]: { body: "c1" },
    [`${R}/git/trees/c1?recursive=1`]: { body: { tree: ["README.md", "src/a.js"].map((path) => ({ path, type: "blob" })) } },
    "https://raw.githubusercontent.com/o/r/c1/README.md": { body: "# R" },
  });
  const scan = await runScan(e, { id, reason: "admin" }, { fetchImpl: f });
  assert.equal(scan.ai, true);
  assert.deepEqual(e.SCANS.sent.at(-1).body, { id, reason: "ai" });
  const asker = fakeAsker({ repo: { summary: "R does things.", components: [{ id: "src", name: "Source", folder: "src", responsibility: "The code." }], externals: [], relationships: [] } });
  const r = await runScan(e, { id, reason: "ai" }, { asker });
  assert.equal(r.files, 3);
  assert.equal(JSON.parse(e.SPACE.objects.get(`space/${id}/files/area.json`)).entities[0].summary, "R does things.");

  const off = env({ ANTHROPIC_API_KEY: "sk-test" });
  await store.addAddress(off.DB, { id, url: "https://github.com/o/r", kind: "git" });
  await store.setSetting(off.DB, "ai_enabled", 0);
  assert.equal((await runScan(off, { id, reason: "admin" }, { fetchImpl: f })).ai, false, "switched off in /admin");
  const nokey = env();
  await store.addAddress(nokey.DB, { id, url: "https://github.com/o/r", kind: "git" });
  assert.equal((await runScan(nokey, { id, reason: "admin" }, { fetchImpl: f })).ai, false, "no API key");
});

// ── The monthly token budget ──

/** A stand-in that spends `tokens` on every answer, like Claude's usage. */
function costly(answers, tokens) {
  const inner = fakeAsker(answers);
  return { ...inner, async ask(req) { const r = await inner.ask(req); return { ...r, usage: { input_tokens: tokens - 10, output_tokens: 10, cache_read_input_tokens: 0 } }; } };
}

test("AI budget: the tokens each answer used are added up for the month, cached input and output included", async () => {
  const e = env();
  assert.equal(await store.aiUsed(e.DB), 0);
  assert.equal(store.tokensOf({ input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 5, cache_read_input_tokens: 3 }), 128);
  assert.equal(store.tokensOf(undefined), 0);
  await store.addAiUsed(e.DB, 128);
  await store.addAiUsed(e.DB, 72);
  await store.addAiUsed(e.DB, 0);
  await store.addAiUsed(e.DB, -5);
  assert.equal(await store.aiUsed(e.DB), 200);
  assert.equal(await store.aiUsed(e.DB, new Date("2030-01-15T00:00:00Z")), 0, "another month starts again at nothing");
  assert.equal(store.monthOf(new Date("2026-12-31T23:59:59Z")), "2026-12");
  assert.equal(store.aiBudget({ ai_budget_tokens: "1500" }), 1500);
  assert.equal(store.aiBudget({}), 0);
  assert.equal(store.aiBudget({ ai_budget_tokens: "x" }), 0);
  assert.equal(await store.aiSpent(e.DB, { ai_budget_tokens: "200" }), true);
  assert.equal(await store.aiSpent(e.DB, { ai_budget_tokens: "201" }), false);
  assert.equal(await store.aiSpent(e.DB, { ai_budget_tokens: "0" }), false, "no budget never stops");
  assert.equal(await store.aiSpent(e.DB, {}), false);
});

test("AI step: with no budget every answer's tokens are counted and nothing stops", async () => {
  const e = env();
  const id = await addressId("https://shop.is");
  await seedSite(e, id);
  const asker = costly({ "/": reading("utility"), "/vorur": reading("catalog"), "/frettir": reading("news"), "/minar-sidur": reading("account") }, 1000);
  const r = await runAi(e, id, { asker });
  assert.equal(r.asked, 4);
  assert.equal(r.waiting, 0);
  assert.equal(await store.aiUsed(e.DB), 4000);
});

test("AI step: once the month's budget is spent nothing more is asked; what waits keeps its older reading and the address keeps needing the step", async () => {
  const e = env();
  const id = await addressId("https://shop.is");
  await seedSite(e, id);
  await e.DB.prepare("UPDATE scans SET needs_ai = 1 WHERE address_id = ?").bind(id).run();
  // An older reading of /vorur, made from other input, is kept while the new one waits.
  await store.putJson(e.SPACE, `space/${id}/ai/sections/vorur.json`, { hash: "older", data: { ...reading("catalog"), family: "commerce", evidence: "pages" }, at: "2026-10-01T00:00:00Z" });
  await store.setSetting(e.DB, "ai_budget_tokens", 2500);
  const asker = costly({ "/": reading("utility"), "/frettir": reading("news"), "/minar-sidur": reading("account") }, 1000);
  const r = await runAi(e, id, { asker });
  assert.equal(r.asked, 3, "three answers of 1000 take the budget of 2500 past it, and the fourth section waits");
  assert.equal(r.waiting, 1);
  assert.equal(asker.asked.length, 3);
  assert.equal(await store.aiUsed(e.DB), 3000);
  const idx = JSON.parse(e.SPACE.objects.get(`space/${id}/index.json`));
  assert.equal(idx.needsAi, 1);
  assert.equal((await store.address(e.DB, id)).needs_ai, 1, "still waiting for the AI step");
  assert.ok(idx.paths.includes("vorur/area.json"), "the older reading of the waiting section is still shown");
  // The next month the budget is empty again, and the rest is read.
  assert.equal(await store.aiSpent(e.DB, { ai_budget_tokens: "2500" }, new Date(Date.now() + 40 * 24 * 3600 * 1000)), false);
});

test("AI step: a budget already spent asks nothing, and a repository waits whole", async () => {
  const e = env({ ANTHROPIC_API_KEY: "sk-test" });
  const id = await addressId("https://github.com/o/r");
  await store.addAddress(e.DB, { id, url: "https://github.com/o/r", kind: "git" });
  await store.setSetting(e.DB, "ai_budget_tokens", 100);
  await store.addAiUsed(e.DB, 100);
  const R = "https://api.github.com/repos/o/r";
  const f = fakeFetch({
    [R]: { body: { default_branch: "main" } }, [`${R}/commits/main`]: { body: "c1" },
    [`${R}/git/trees/c1?recursive=1`]: { body: { tree: ["README.md", "src/a.js"].map((path) => ({ path, type: "blob" })) } },
    "https://raw.githubusercontent.com/o/r/c1/README.md": { body: "# R" },
  });
  const scan = await runScan(e, { id, reason: "admin" }, { fetchImpl: f });
  assert.equal(scan.ai, false, "the scan goes on, but sends no AI message");
  assert.equal(e.SCANS.sent.some((m) => m.body.reason === "ai"), false);
  assert.equal((await store.address(e.DB, id)).status, "done");
  assert.equal((await store.address(e.DB, id)).needs_ai, 1);
  const asker = costly({ repo: { summary: "R.", components: [], externals: [], relationships: [] } }, 50);
  const r = await runScan(e, { id, reason: "ai" }, { asker });
  assert.equal(r.skipped, "AI budget spent");
  assert.equal(asker.asked.length, 0, "nothing was asked");
  assert.equal((await store.address(e.DB, id)).needs_ai, 1);
  // Raising the budget lets the step run, and it is counted.
  await store.setSetting(e.DB, "ai_budget_tokens", 1000);
  const again = await runScan(e, { id, reason: "ai" }, { asker });
  assert.equal(again.asked, 1);
  assert.equal(await store.aiUsed(e.DB), 150);
  assert.equal((await store.address(e.DB, id)).needs_ai, 0);
});
