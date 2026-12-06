// The zizd pipeline files (.zazzle/zizd/pipelines/): what the owner copies into the orchestrator, checked against the step folders they name.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, access } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const dir = new URL(".zazzle/zizd/pipelines/", root);
const exists = (p) => access(new URL(p, root)).then(() => true, () => false);
const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
const pipelines = Object.fromEntries(await Promise.all(files.map(async (f) => [f.replace(/\.json$/, ""), JSON.parse(await readFile(new URL(f, dir), "utf8"))])));

test("there are three pipelines, each with the id the orchestrator names it by", () => {
  assert.deepEqual(files, ["crawler.json", "generator.json", "site.json"]);
  for (const [name, p] of Object.entries(pipelines)) assert.equal(p.id, `david-brandt-the-icelander/cyberspace-explorer:${name}`);
  assert.equal(new Set(Object.values(pipelines).map((p) => p.id)).size, 3);
});

test("every step names a folder with a Dockerfile and a run.sh, under a path the pipeline watches", async () => {
  for (const [name, p] of Object.entries(pipelines)) {
    assert.ok(p.steps.length >= 2, name);
    assert.equal(new Set(p.steps.map((s) => s.name)).size, p.steps.length, `${name}: step names are unique`);
    for (const s of p.steps) {
      assert.ok(await exists(`${s.path}/Dockerfile`), `${name}/${s.name}: ${s.path}/Dockerfile`);
      assert.ok(await exists(`${s.path}/run.sh`), `${name}/${s.name}: ${s.path}/run.sh`);
      assert.ok(p.paths.some((w) => s.path === w || s.path.startsWith(`${w}/`)), `${name}/${s.name}: ${s.path} is watched`);
    }
    for (const w of p.paths) assert.ok(await exists(w), `${name}: watched path ${w} exists`);
  }
});

test("one step starts the deploy phase, and every deploy-phase step names the key it needs", () => {
  for (const [name, p] of Object.entries(pipelines)) {
    const deploying = p.steps.filter((s) => s.deploys);
    assert.equal(deploying.length, 1, name);
  }
  assert.deepEqual(pipelines.generator.steps.filter((s) => s.deploys).map((s) => s.name), ["release"]);
  for (const n of ["site", "crawler"]) {
    const steps = pipelines[n].steps, first = steps.findIndex((s) => s.deploys);
    assert.deepEqual(steps.slice(first).map((s) => s.name), ["provision", "deploy"], n);
    assert.equal(steps[first].path, ".zazzle/zizd/provision", n);
    for (const s of steps.slice(first)) assert.deepEqual(s.config, ["CLOUDFLARE_API_TOKEN"], `${n}/${s.name}`);
  }
  assert.deepEqual(pipelines.generator.environments.release.config, { release: ["GITHUB_TOKEN"] });
  assert.equal(pipelines.generator.environments.release.branch, "release/generator");
});

test("no value of a secret is written in a pipeline file", async () => {
  for (const f of files) assert.doesNotMatch(await readFile(new URL(f, dir), "utf8"), /[A-Za-z0-9_-]{32,}/, f);
});

test("the README's pipeline files are the ones in this folder", async () => {
  const readme = await readFile(new URL(".zazzle/zizd/README.md", root), "utf8");
  for (const [name, p] of Object.entries(pipelines)) {
    const block = readme.match(new RegExp("`" + name + "`:\\n\\n```json\\n([\\s\\S]*?)\\n```"))?.[1];
    assert.ok(block, `README has ${name}`);
    assert.deepEqual(JSON.parse(block), p, name);
  }
});

test("provision creates the resources both Workers' configurations name", async () => {
  const run = await readFile(new URL(".zazzle/zizd/provision/run.sh", root), "utf8");
  const names = (re) => [...run.matchAll(re)].map((m) => m[1]);
  const [db] = names(/^db=(\S+)/gm), [bucket] = names(/ bucket=(\S+)/gm), [queues] = names(/ queues="([^"]+)"/gm);
  for (const f of ["wrangler.jsonc", "crawler/wrangler.jsonc"]) {
    const c = await readFile(new URL(f, root), "utf8");
    assert.match(c, new RegExp(`"database_name": "${db}"`), f);
    assert.match(c, new RegExp(`"bucket_name": "${bucket}"`), f);
    for (const q of [...c.matchAll(/"(?:queue|dead_letter_queue)": "([^"]+)"/g)].map((m) => m[1])) assert.ok(queues.split(" ").includes(q), `${f}: ${q}`);
  }
});

// zeeconfig and zeecrets (.zazzle/zizd/README.md, "Configuration and secrets"): each Worker's deploy step names its
// folders, and the vars baked into its wrangler configuration, the bootstrap, satisfy its zeeconfig schema.
const jsonc = (text) => JSON.parse(text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
for (const [name, config] of [["site", "wrangler.jsonc"], ["crawler", "crawler/wrangler.jsonc"]]) {
  test(`${name}: the deploy step names its zeeconfig and zeecrets folders, and the baked vars satisfy the schema`, async () => {
    const deploy = pipelines[name].steps.find((s) => s.name === "deploy");
    assert.equal(deploy.zeeconfig, `.zazzle/zizd/${name}/zeeconfig`);
    assert.equal(deploy.zeecrets, `.zazzle/zizd/${name}/zeecrets`);
    const json = async (p) => JSON.parse(await readFile(new URL(p, root), "utf8"));
    for (const p of ["zeeconfig/manifest.json", "zeeconfig/schema.json", "zeecrets/manifest.json", "zeecrets/schema.json"]) assert.ok(await exists(`.zazzle/zizd/${name}/${p}`), p);
    assert.deepEqual((await json(`.zazzle/zizd/${name}/zeeconfig/manifest.json`)).environments[""], "production");
    const schema = await json(`.zazzle/zizd/${name}/zeeconfig/schema.json`);
    const secrets = await json(`.zazzle/zizd/${name}/zeecrets/schema.json`);
    const vars = jsonc(await readFile(new URL(config, root), "utf8")).vars;
    for (const k of schema.required) assert.ok(k in vars, `${config} bakes ${k}`);
    for (const [k, v] of Object.entries(vars)) {
      const p = schema.properties[k];
      assert.ok(p, `${config}: ${k} is in the zeeconfig schema`);
      assert.equal(typeof v, "string", k);
      if (p.enum) assert.ok(p.enum.includes(v), k);
      if (p.pattern) assert.match(v, new RegExp(p.pattern), k);
      if (p.minLength) assert.ok(v.length >= p.minLength, k);
    }
    for (const k of Object.keys(schema.properties)) {
      assert.doesNotMatch(k, /_TOKEN$|_SECRET$|_KEY$|PASSWORD/i, `${k} is configuration, not a secret`);
      assert.ok(!(k in secrets.properties), `${k} is in one place only`);
    }
  });
}
