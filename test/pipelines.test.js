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

test("only the last step of a pipeline deploys, and a deploying step names the key it needs", () => {
  for (const [name, p] of Object.entries(pipelines)) {
    const deploying = p.steps.filter((s) => s.deploys);
    assert.deepEqual(deploying.map((s) => s.name), [p.steps.at(-1).name], name);
  }
  for (const n of ["site", "crawler"]) assert.deepEqual(pipelines[n].steps.at(-1).config, ["CLOUDFLARE_API_TOKEN"], n);
  assert.deepEqual(pipelines.generator.environments.release.config, { release: ["GITHUB_RELEASE_TOKEN"] });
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
