// The work functions of index.html (zeerah's work in a zspace, draft 7 §8.5): its work-world block is run here, as
// test/space.test.js runs Cyberspace's, against the small zspace in test/fixtures/work.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash, createPublicKey, verify } from "node:crypto";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const block = html.match(/\/\* work-world:start \*\/([\s\S]*?)\/\* work-world:end \*\//);
assert.ok(block, "index.html has no work-world block");
const context = vm.createContext({ URL, URLSearchParams, TextEncoder, TextDecoder, crypto: globalThis.crypto });
vm.runInContext(block[1], context);
const f = vm.runInContext(`({ workRef, docOfRef, workIndex, taskTree, flatTasks, itemOf, workOn, workCount, assigneeKey, claimState, planItems, boardColumns,
  boardChoices, boardQuery, parseBoardQuery, milestoneRows, waitingList, workServiceUrl, workCall, workEdit, workSummary, signedParts, preparedProblem,
  b64url, b64urlDecode, passkeyRequest, signatureOf, commitBody, WORK_STATES, oauthSettings, oauthRedirectUri, pkceChallenge, authorizeUrl, oauthCallback,
  withoutCallback, tokenForm, tokenOf, tokenAction, workHeaders, pagePasskeyRp, defaultZeerahService, passkeyCreation, cborItem, attestedCredential,
  coseP256Point, passkeyRegistration, passkeyOrigins, contributorEntry })`, context);
const plain = (v) => JSON.parse(JSON.stringify(v));

// The fixture's documents as the page hands them over: area and id from where each file is, as the directory form places them.
const parts = new URL("./fixtures/work/.zazzcat-com/parts/", import.meta.url);
async function readDocs(dir = parts, area = ".") {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...(await readDocs(new URL(e.name + "/", dir), area === "." ? e.name : `${area}/${e.name}`)));
    else if (e.name.endsWith(".json")) {
      const d = JSON.parse(await readFile(new URL(e.name, dir), "utf8"));
      out.push({ area, id: e.name.slice(0, -5), kind: d.kind, entities: d.entities, components: d.components, relatedViews: d.relatedViews, src: { file: `${area}/${e.name}` } });
    }
  }
  return out;
}
const docs = await readDocs();
const ix = f.workIndex(docs);
const refs = (list) => plain(list.map((x) => x.ref));
const tree = (list) => plain(list.map((t) => (t.children.length ? [t.ref, tree(t.children)] : t.ref)));

test("references are written one way: the root is '.', an area has no trailing slash", () => {
  assert.equal(f.workRef("api#feature/login"), "api#feature/login");
  assert.equal(f.workRef(" api/#feature/login "), "api#feature/login");
  assert.equal(f.workRef("./#requirements/fast"), ".#requirements/fast");
  assert.equal(f.workRef(".#plan"), ".#plan");
  for (const bad of ["", "api", "api#", "#x", "a#b/c/d", null, undefined]) assert.equal(f.workRef(bad), null, String(bad));
  assert.equal(f.docOfRef("src/api#feature/login"), "src/api#feature");
  assert.equal(f.docOfRef("src/api#feature"), "src/api#feature");
});

test("the index finds every record, the work kinds in their lists, and which documents' relatedViews name which", () => {
  assert.equal(ix.records.get("api#component/store").kind, "component");
  assert.equal(ix.records.get(".#requirements/fast").src.file, "./requirements.json");
  assert.deepEqual(refs(ix.items), ["api#backlog/faster-login", "api#backlog/quick", "api#backlog/store-cache"]);
  assert.equal(ix.tasks.length, 6);
  assert.deepEqual(refs(ix.milestones), [".#roadmap/m1", ".#roadmap/m2"]);
  assert.deepEqual([...ix.namedBy.get("api#feature")], ["api#capability"]);
  assert.deepEqual([...ix.namedBy.get("api#capability")], ["api#feature"]);
  assert.deepEqual([...ix.namedBy.get("api#component")], ["api#operation"]);
});

test("the work on a record: its own items with their task trees, and the blockers on them", () => {
  const w = f.workOn(ix, "api#feature/login");
  assert.deepEqual(refs(w.items), ["api#backlog/faster-login"]);
  assert.equal(w.items[0].via, null);
  assert.deepEqual(tree(w.items[0].tasks), [["api#tasks/write-login", ["api#tasks/test-login"]]]);
  assert.deepEqual(refs(w.tasks), ["api#tasks/write-login", "api#tasks/test-login"]);
  assert.deepEqual(refs(w.blockers), []);
  // A requirement is an anchor too; a component's item is blocked through one of its tasks.
  assert.deepEqual(refs(f.workOn(ix, ".#requirements/fast").items), ["api#backlog/quick"]);
  const store = f.workOn(ix, "api#component/store");
  assert.deepEqual(refs(store.items), ["api#backlog/store-cache"]);
  assert.deepEqual(refs(store.blockers), ["api#blockers/session-length"]);
  assert.deepEqual(plain(f.workCount(ix, store)), { direct: 1, related: 0, tasks: 2, states: { ready: 0, doing: 0, review: 0, blocked: 2 }, blockers: 1 });
});

test("the work through relatedViews: a record of a document that another document's relatedViews name gets that document's items, marked via it", () => {
  // api#capability names api#feature, so the feature's items reach every record of the capability document…
  const w = f.workOn(ix, "api#capability/auth");
  assert.deepEqual(refs(w.items), ["api#backlog/faster-login"]);
  assert.equal(w.items[0].via, "api#feature");
  assert.deepEqual(plain(f.workCount(ix, w)), { direct: 0, related: 1, tasks: 0, states: { ready: 0, doing: 0, review: 0, blocked: 0 }, blockers: 0 });
  // …and of the operation document, which api#feature names too; api#operation names api#component, whose store's item stays
  // there: it is the document named that gets the work, not the one naming it.
  assert.deepEqual(plain(f.workOn(ix, "api#operation/post-login").items.map((x) => [x.ref, x.via])), [["api#backlog/faster-login", "api#feature"]]);
  assert.deepEqual(refs(f.workOn(ix, "api#component/web").items), []);
  // The other feature has no item of its own, and the capability's document, which names it, has none either.
  assert.deepEqual(refs(f.workOn(ix, "api#feature/signup").items), []);
  // A record's own items come before those through related views, each group in rank order.
  const both = f.workIndex([...docs, { area: "api", id: "more", kind: "backlog", entities: [{ id: "x", title: "X", summary: "X", type: "chore", rank: 9, relationships: [{ relation: "affects", ref: "api#feature/signup" }] }] }]);
  assert.deepEqual(plain(f.workOn(both, "api#capability/auth").items.map((x) => [x.ref, x.via])), [["api#backlog/faster-login", "api#feature"], ["api#more/x", "api#feature"]]);
  const own = f.workIndex([...docs, { area: "api", id: "more", kind: "backlog", entities: [{ id: "x", title: "X", summary: "X", type: "chore", rank: 9, relationships: [{ relation: "affects", ref: "api#capability/auth" }] }] }]);
  assert.deepEqual(plain(f.workOn(own, "api#capability/auth").items.map((x) => [x.ref, x.via])), [["api#more/x", null], ["api#backlog/faster-login", "api#feature"]]);
  assert.deepEqual(refs(f.workOn(ix, "nothing").items), []);
});

test("tasks hang off their item through partOf, transitively, in rank order; a loop doesn't hang the page", () => {
  assert.deepEqual(tree(f.taskTree(ix, "api#backlog/quick")), ["api#tasks/dashboard", "api#tasks/measure"]);
  assert.deepEqual(refs(f.flatTasks(f.taskTree(ix, "api#backlog/faster-login"))), ["api#tasks/write-login", "api#tasks/test-login"]);
  assert.equal(f.itemOf(ix, ix.records.get("api#tasks/test-login")).ref, "api#backlog/faster-login");
  const loop = f.workIndex([{ area: ".", id: "tasks", kind: "tasks", entities: [
    { id: "a", state: "ready", partOf: { ref: ".#tasks/b" } }, { id: "b", state: "ready", partOf: { ref: ".#tasks/a" } }] }]);
  assert.equal(f.itemOf(loop, loop.records.get(".#tasks/a")), null);
  assert.deepEqual(tree(f.taskTree(loop, ".#tasks/a")), [".#tasks/b"]);
});

test("the Board groups tasks by state, rank then id, and filters by area, plan, milestone, team and assignee", () => {
  const cols = (flt) => plain(Object.fromEntries(Object.entries(f.boardColumns(ix, flt)).map(([s, list]) => [s, list.map((t) => t.rec.id)])));
  assert.deepEqual(cols({}), { ready: ["dashboard", "measure"], doing: ["write-login"], review: ["test-login"], blocked: ["cache-keys", "evict"] });
  assert.equal(f.boardColumns(ix, {}).doing[0].item.ref, "api#backlog/faster-login");
  assert.deepEqual(cols({ area: "api" }), cols({}));
  assert.deepEqual(cols({ area: "." }), cols({}));
  assert.deepEqual(cols({ area: "web" }), { ready: [], doing: [], review: [], blocked: [] });
  // Plan v2 scopes plan v1, which scopes faster-login.
  assert.deepEqual([...f.planItems(ix, ".#plan/v2")].sort(), ["api#backlog/faster-login", "api#backlog/store-cache"]);
  assert.deepEqual(cols({ plan: ".#plan/v1" }), { ready: [], doing: ["write-login"], review: ["test-login"], blocked: [] });
  assert.deepEqual(cols({ milestone: ".#roadmap/m1" }), { ready: ["dashboard", "measure"], doing: ["write-login"], review: ["test-login"], blocked: [] });
  // Team core: the task assigned to it, and those of its members (u-ada); not u-cy, who is in web.
  assert.deepEqual(cols({ team: ".#teams/core" }), { ready: ["measure"], doing: ["write-login"], review: [], blocked: [] });
  assert.deepEqual(cols({ assignee: "u-cy" }), { ready: [], doing: [], review: [], blocked: ["cache-keys"] });
  assert.deepEqual(cols({ assignee: ".#teams/core" }), { ready: ["measure"], doing: [], review: [], blocked: [] });
  assert.deepEqual(cols({ plan: ".#plan/v2", assignee: "u-bot" }), { ready: [], doing: [], review: ["test-login"], blocked: [] });
  // Unranked tasks come after ranked ones, by id.
  const r = f.workIndex([{ area: ".", id: "tasks", kind: "tasks", entities: [{ id: "b", state: "ready" }, { id: "a", state: "ready" }, { id: "c", state: "ready", rank: 5 }, { id: "d", state: "done" }] }]);
  assert.deepEqual(plain(f.boardColumns(r).ready.map((t) => t.rec.id)), ["c", "a", "b"]);
});

test("the Board's filters: what they offer, and their place in the address", () => {
  assert.deepEqual(plain(f.boardChoices(ix)), {
    areas: ["api"],
    plans: [{ ref: ".#plan/v1", title: "Version 1" }, { ref: ".#plan/v2", title: "Version 2" }],
    milestones: [{ ref: ".#roadmap/m1", title: "Faster sign-in" }, { ref: ".#roadmap/m2", title: "A sturdier store" }],
    teams: [{ ref: ".#teams/core", title: "Core" }, { ref: ".#teams/web", title: "Web" }],
    assignees: ["u-ada", "u-bot", "u-cy"],
  });
  const q = f.boardQuery({ area: "api", team: ".#teams/core", assignee: "", other: "x" });
  assert.equal(q, "area=api&team=.%23teams%2Fcore");
  assert.deepEqual(plain(f.parseBoardQuery(q)), { area: "api", team: ".#teams/core" });
  assert.deepEqual(plain(f.parseBoardQuery("x=1&plan=%E0&=2")), { plan: "%E0" });
});

test("the milestones in order, with their items and how many of their tasks are in each state", () => {
  const rows = f.milestoneRows(ix);
  assert.deepEqual(plain(rows.map((m) => [m.rec.id, m.items.map((i) => i.ref), m.counts, m.tasks])), [
    ["m1", ["api#backlog/faster-login", "api#backlog/quick"], { ready: 2, doing: 1, review: 1, blocked: 0 }, 4],
    ["m2", ["api#backlog/store-cache"], { ready: 0, doing: 0, review: 0, blocked: 2 }, 2],
  ]);
  assert.deepEqual(plain(rows[0].items[1].counts), { ready: 2, doing: 0, review: 0, blocked: 0 });
  // An item that is done is deleted: the reference stays, with no record.
  const gone = f.workIndex([...docs.filter((d) => d.kind !== "roadmap"), { area: ".", id: "roadmap", kind: "roadmap", entities: [{ id: "m", title: "M", items: [{ ref: "api#backlog/gone" }] }] }]);
  assert.deepEqual(plain(f.milestoneRows(gone)[0].items), [{ ref: "api#backlog/gone", rec: null, counts: { ready: 0, doing: 0, review: 0, blocked: 0 }, tasks: 0 }]);
});

test("Waiting: open decisions, open blockers with what they hold, and blocked tasks no blocker names", () => {
  const w = f.waitingList(ix);
  assert.deepEqual(refs(w.decisions), [".#decisions/session-length"]);
  assert.deepEqual(refs(w.blockers), ["api#blockers/session-length"]);
  assert.deepEqual(plain(w.blockers[0].holds.map((h) => [h.ref, h.rec?.state])), [["api#tasks/cache-keys", "blocked"]]);
  assert.deepEqual(refs(w.strays), ["api#tasks/evict"]);
  // A resolved blocker waits on nobody, and its task becomes a stray.
  const resolved = f.workIndex(docs.map((d) => (d.kind === "blockers" ? { ...d, entities: d.entities.map((e) => ({ ...e, status: "resolved" })) } : d)));
  assert.deepEqual(refs(f.waitingList(resolved).blockers), []);
  assert.deepEqual(refs(f.waitingList(resolved).strays), ["api#tasks/cache-keys", "api#tasks/evict"]);
});

test("assignees and claims", () => {
  assert.equal(f.assigneeKey({ kind: "person", id: "u-ada" }), "u-ada");
  assert.equal(f.assigneeKey({ kind: "team", ref: "./#teams/core" }), ".#teams/core");
  assert.equal(f.assigneeKey(null), null);
  assert.equal(f.claimState("2099-01-01T12:00:00Z", "2026-12-02T00:00:00Z"), "live");
  assert.equal(f.claimState("2026-01-01T00:00:00Z", "2026-12-02T00:00:00Z"), "lapsed");
  assert.equal(f.claimState(undefined, "2026-12-02T00:00:00Z"), null);
});

test("the service's address: https, or http on this machine; each call under /v1/repos/{owner}/{repo}", () => {
  assert.equal(f.workServiceUrl("https://zeerah.example.com/"), "https://zeerah.example.com");
  assert.equal(f.workServiceUrl(" https://x.test/zeerah/ "), "https://x.test/zeerah");
  assert.equal(f.workServiceUrl("http://localhost:8787"), "http://localhost:8787");
  for (const bad of ["http://zeerah.example.com", "javascript:alert(1)", "zeerah.example.com", "", null]) assert.equal(f.workServiceUrl(bad), null, String(bad));
  assert.equal(f.workCall("https://z.test/", "o", "my repo", "prepare"), "https://z.test/v1/repos/o/my%20repo/prepare");
});

test("the edits the page makes, as prepare bodies, and nothing else", () => {
  assert.deepEqual(plain(f.workEdit("state", "api#tasks/measure", "doing")), { op: "state", args: { ref: "api#tasks/measure", state: "doing" } });
  assert.deepEqual(plain(f.workEdit("assign", "api#tasks/measure", { person: "u-ada" })), { op: "assign", args: { ref: "api#tasks/measure", person: "u-ada" } });
  assert.deepEqual(plain(f.workEdit("assign", "api#tasks/measure", { team: "./#teams/core" })), { op: "assign", args: { ref: "api#tasks/measure", team: ".#teams/core" } });
  assert.deepEqual(plain(f.workEdit("unassign", "api#tasks/measure")), { op: "release", args: { ref: "api#tasks/measure" } });
  assert.deepEqual(plain(f.workEdit("rank", "api#backlog/quick", "2.5")), { op: "rank", args: { ref: "api#backlog/quick", rank: 2.5 } });
  assert.deepEqual(plain(f.workEdit("comment", "api#tasks/measure", "  Done soon.  ")), { op: "comment", args: { ref: "api#tasks/measure", text: "Done soon." } });
  assert.deepEqual(plain(f.workEdit("add", "api#feature/signup", { title: " Faster sign-up ", type: "feature", summary: "", area: "api" })),
    { op: "add", args: { area: "api", title: "Faster sign-up", type: "feature", affects: ["api#feature/signup"] } });
  assert.deepEqual(plain(f.workEdit("add", ".#requirements/fast", { title: "T", type: "spike", summary: "S" })).args, { area: ".", title: "T", type: "spike", affects: [".#requirements/fast"], summary: "S" });
  for (const [kind, ref, v] of [["state", "api#tasks/measure", "done"], ["assign", "api#tasks/measure", { person: "Ada Lovelace" }], ["assign", "api#tasks/measure", { person: "u1", team: ".#teams/core" }],
    ["rank", "api#tasks/measure", ""], ["rank", "api#tasks/measure", "soon"], ["comment", "api#tasks/measure", " "], ["add", "api#feature", { title: "T", type: "feature" }],
    ["add", "api#feature/login", { title: "", type: "feature" }], ["add", "api#feature/login", { title: "T", type: "epic" }], ["delete", "api#tasks/measure"], ["state", "nothing", "ready"]]) {
    assert.throws(() => f.workEdit(kind, ref, v), (e) => typeof e.message === "string" && e.message.length > 0, `${kind} ${JSON.stringify(v)}`);
  }
  assert.equal(f.workSummary(f.workEdit("assign", "api#tasks/measure", { agent: "u-bot" })), "assign api#tasks/measure to agent u-bot");
  assert.equal(f.workSummary(f.workEdit("state", "api#tasks/measure", "review")), "state api#tasks/measure review");
  assert.equal(f.workSummary(f.workEdit("add", "api#feature/login", { title: "T", type: "defect", area: "api" })), 'add defect "T" in api, affecting api#feature/login');
});

test("base64url, without padding, both ways", () => {
  const cases = [[[], ""], [[0xff], "_w"], [[0xfb, 0xff], "-_8"], [[1, 2, 3], "AQID"], [Array.from("hello world", (c) => c.charCodeAt(0)), "aGVsbG8gd29ybGQ"]];
  for (const [bytes, text] of cases) {
    assert.equal(f.b64url(bytes), text);
    assert.equal(f.b64url(new Uint8Array(bytes)), text);
    assert.equal(f.b64url(new Uint8Array(bytes).buffer), text);
    assert.deepEqual([...f.b64urlDecode(text)], bytes);
  }
  const random = Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) & 255);
  assert.equal(f.b64url(random), Buffer.from(random).toString("base64url"));
  assert.deepEqual([...f.b64urlDecode(Buffer.from(random).toString("base64"))], [...random]);
  // A view onto part of a buffer is read where it starts.
  assert.equal(f.b64url(new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4)), "AQID");
  for (const bad of ["a", "ab$c", "abcde"]) assert.throws(() => f.b64urlDecode(bad), (e) => /base64url/.test(e.message));
});

// A prepared change as the service would answer it: the signed text of SPEC.md §2 and its SHA-256 as the challenge.
const parent = "a".repeat(40), sha = (s) => createHash("sha256").update(s).digest();
const signedText = ["zeerah-work-v1", parent, "u-ada", `.zazzcat-com/parts/api/tasks.json\t${sha("new").toString("hex")}`].join("\n");
const prepared = { parent, changes: [{ path: ".zazzcat-com/parts/api/tasks.json", content: "new" }], signedText, challenge: sha(signedText).toString("base64url") };

test("a prepared change is read back and checked before anyone signs it", () => {
  assert.deepEqual(plain(f.signedParts(signedText)), { parent, signer: "u-ada", files: [{ path: ".zazzcat-com/parts/api/tasks.json", sha256: sha("new").toString("hex") }] });
  assert.deepEqual(plain(f.signedParts(signedText + "\n.zazzcat-com/parts/api/old.json\t-")).files[1], { path: ".zazzcat-com/parts/api/old.json", sha256: null });
  assert.equal(f.signedParts("zeerah-work-v2\n" + signedText.split("\n").slice(1).join("\n")), null);
  assert.equal(f.preparedProblem(prepared, "u-ada"), null);
  assert.match(f.preparedProblem(prepared, "u-bo"), /for u-ada, not for u-bo/);
  assert.match(f.preparedProblem({ ...prepared, parent: "b".repeat(40) }, "u-ada"), /another commit/);
  assert.match(f.preparedProblem({ ...prepared, signedText: signedText.replace(".zazzcat-com/parts/api/tasks.json", "src/app.js") }, "u-ada"), /not a work document/);
  assert.match(f.preparedProblem({ ...prepared, signedText: ["zeerah-work-v1", parent, "u-ada"].join("\n") }, "u-ada"), /changes nothing/);
  assert.match(f.preparedProblem({}, "u-ada"), /no signed text/);
});

test("the passkey is asked for the challenge's bytes, with user verification; its assertion becomes the signature JSON and the commit body", () => {
  const req = f.passkeyRequest({ ...prepared, rpId: "icelander.net", allowCredentials: ["AQID", { id: "BAUG", transports: ["internal"] }] }).publicKey;
  assert.deepEqual([...req.challenge], [...sha(signedText)]);
  assert.equal(req.userVerification, "required");
  assert.equal(req.rpId, "icelander.net");
  assert.deepEqual(plain(req.allowCredentials.map((c) => [c.type, [...c.id], c.transports ?? null])), [["public-key", [1, 2, 3], null], ["public-key", [4, 5, 6], ["internal"]]]);
  const bare = f.passkeyRequest(prepared).publicKey;
  assert.ok(!("rpId" in bare) && !("allowCredentials" in bare));
  assert.equal(f.passkeyRequest({ ...prepared, rp_id: "x.test" }).publicKey.rpId, "x.test");
  const signature = f.signatureOf({ authenticatorData: new Uint8Array([1, 2, 3]).buffer, clientDataJSON: new Uint8Array([123, 125]).buffer, signature: new Uint8Array([0xfb, 0xff]).buffer });
  assert.deepEqual(plain(signature), { alg: "webauthn-es256", authenticator_data: "AQID", client_data_json: "e30", signature: "-_8" });
  assert.deepEqual(plain(f.commitBody(prepared, "state api#tasks/measure doing", "u-ada", signature)), {
    parent, changes: prepared.changes, summary: "state api#tasks/measure doing", signer: "u-ada", signature: { alg: "webauthn-es256", authenticator_data: "AQID", client_data_json: "e30", signature: "-_8" },
  });
});

// The service's GET /v1/oauth answer, as zeerah's service gives it.
const oauth = {
  issuer: "https://icelander.net/apps/identity", authorization_endpoint: "https://icelander.net/apps/identity/oauth/authorize", token_endpoint: "https://icelander.net/apps/identity/oauth/token",
  revocation_endpoint: "https://icelander.net/apps/identity/oauth/revoke", client_id: "c_explorer", resource: "https://zazzcat.com/apps/zeerah/mcp", scopes: ["work:read", "work:write"],
};
const settings = f.oauthSettings(oauth);

test("the service's sign-in settings are taken only with https endpoints, a client and a resource", () => {
  assert.deepEqual(plain(settings), {
    issuer: oauth.issuer, authorize: oauth.authorization_endpoint, token: oauth.token_endpoint, revoke: oauth.revocation_endpoint,
    clientId: "c_explorer", resource: "https://zazzcat.com/apps/zeerah/mcp", scope: "work:read work:write",
  });
  for (const bad of [null, "x", {}, { ...oauth, client_id: "" }, { ...oauth, client_id: 3 }, { ...oauth, token_endpoint: "http://icelander.net/t" }, { ...oauth, authorization_endpoint: "javascript:alert(1)" }, { ...oauth, resource: undefined }]) {
    assert.equal(f.oauthSettings(bad), null, JSON.stringify(bad));
  }
  assert.equal(f.oauthSettings({ ...oauth, token_endpoint: "http://localhost:8788/oauth/token" }).token, "http://localhost:8788/oauth/token", "a login service on this machine");
});

test("the sign-in comes back to the page's own origin and path, which a plain file or a VS Code webview doesn't have", () => {
  const at = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, origin: u.origin, pathname: u.pathname }; };
  assert.equal(f.oauthRedirectUri(at("https://cyberspace-explorer.com/?url=https://github.com/o/r#~board")), "https://cyberspace-explorer.com/");
  assert.equal(f.oauthRedirectUri(at("https://cyberspace-explorer.com/index.html?x=1")), "https://cyberspace-explorer.com/index.html");
  assert.equal(f.oauthRedirectUri(at("http://localhost:8787/")), "http://localhost:8787/");
  assert.equal(f.oauthRedirectUri({ protocol: "file:", hostname: "", origin: "null", pathname: "/home/me/index.html" }), null);
  assert.equal(f.oauthRedirectUri({ protocol: "vscode-webview:", hostname: "abc", origin: "vscode-webview://abc", pathname: "/index.html" }), null);
  assert.equal(f.oauthRedirectUri(at("http://explorer.example/")), null);
  assert.equal(f.oauthRedirectUri(undefined), null);
});

test("PKCE: the S256 challenge of a verifier (RFC 7636's example), and the authorization request", async () => {
  assert.equal(await f.pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  const u = new URL(f.authorizeUrl(settings, { redirectUri: "https://cyberspace-explorer.com/", state: "st4te", challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" }));
  assert.equal(u.origin + u.pathname, "https://icelander.net/apps/identity/oauth/authorize");
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    response_type: "code", client_id: "c_explorer", redirect_uri: "https://cyberspace-explorer.com/", code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256", state: "st4te", resource: "https://zazzcat.com/apps/zeerah/mcp", scope: "work:read work:write",
  });
});

test("the callback: a code only for the state this tab sent and from the issuer; errors said; the address without what was added", () => {
  const pending = { state: "s1", settings };
  assert.deepEqual(plain(f.oauthCallback("?url=https://github.com/o/r", pending)), { kind: "none" });
  assert.deepEqual(plain(f.oauthCallback("", null)), { kind: "none" });
  assert.deepEqual(plain(f.oauthCallback("?code=abc&state=s1&iss=https%3A%2F%2Ficelander.net%2Fapps%2Fidentity", pending)), { kind: "code", code: "abc" });
  assert.deepEqual(plain(f.oauthCallback("?code=abc&state=s1", pending)), { kind: "code", code: "abc" }, "iss is optional");
  assert.match(f.oauthCallback("?code=abc&state=s2", pending).message, /didn't ask for/);
  assert.match(f.oauthCallback("?code=abc", pending).message, /didn't ask for/);
  assert.match(f.oauthCallback("?code=abc&state=s1", null).message, /didn't ask for/);
  assert.match(f.oauthCallback("?code=abc&state=s1&iss=https://evil.example", pending).message, /another issuer/);
  assert.match(f.oauthCallback("?error=access_denied&state=s1", pending).message, /cancelled/);
  assert.match(f.oauthCallback("?error=invalid_scope&error_description=a+scope+this+resource+doesn%27t+offer&state=s1", pending).message, /a scope this resource doesn't offer/);
  assert.equal(f.oauthCallback("?code=&state=s1", pending).kind, "error");
  assert.equal(f.withoutCallback("?code=abc&state=s1&iss=x&url=https%3A%2F%2Fgithub.com%2Fo%2Fr"), "?url=https%3A%2F%2Fgithub.com%2Fo%2Fr");
  assert.equal(f.withoutCallback("?error=access_denied&error_description=no&state=s1"), "");
});

test("tokens: the code and refresh requests, what is kept of the answer, and when to refresh or sign in again", () => {
  assert.deepEqual(Object.fromEntries(f.tokenForm(settings, { code: "abc", verifier: "v".repeat(43), redirectUri: "https://cyberspace-explorer.com/" })), {
    client_id: "c_explorer", grant_type: "authorization_code", code: "abc", redirect_uri: "https://cyberspace-explorer.com/", code_verifier: "v".repeat(43), resource: "https://zazzcat.com/apps/zeerah/mcp",
  });
  assert.deepEqual(Object.fromEntries(f.tokenForm(settings, { refresh: "r1" })), { client_id: "c_explorer", grant_type: "refresh_token", refresh_token: "r1" });
  const now = 1_000_000;
  const t = f.tokenOf({ access_token: "a.b.c", token_type: "Bearer", expires_in: 600, refresh_token: "r1", scope: "work:read work:write" }, now);
  assert.deepEqual(plain(t), { access: "a.b.c", refresh: "r1", expiresAt: now + 600_000, scope: "work:read work:write" });
  assert.equal(f.tokenOf({ access_token: "a2", token_type: "bearer" }, now, t).refresh, "r1", "the refresh token before, when none is given");
  assert.equal(f.tokenOf({ access_token: "a2", token_type: "bearer" }, now).expiresAt, now + 600_000);
  for (const bad of [null, {}, { access_token: "", token_type: "Bearer" }, { access_token: "x", token_type: "mac" }, { error: "invalid_grant" }]) assert.equal(f.tokenOf(bad, now), null, JSON.stringify(bad));
  assert.equal(f.tokenAction(t, now), "use");
  assert.equal(f.tokenAction(t, now + 569_000), "use");
  assert.equal(f.tokenAction(t, now + 571_000), "refresh", "thirty seconds before it ends");
  assert.equal(f.tokenAction({ ...t, refresh: null }, now + 600_000), "sign-in");
  assert.equal(f.tokenAction(null, now), "sign-in");
});

test("calls to the service carry the access token as a bearer, and JSON; never a cookie", () => {
  assert.deepEqual(plain(f.workHeaders("a.b.c", true)), { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer a.b.c" });
  assert.deepEqual(plain(f.workHeaders("a.b.c")), { Accept: "application/json", Authorization: "Bearer a.b.c" });
  assert.deepEqual(plain(f.workHeaders(null, true)), { Accept: "application/json", "Content-Type": "application/json" });
});

// Passkeys on zazzcat.com (decision zazzcat-home): registered and used for the site zazzcat.com, where zeerah takes them.

test("zazzcat.com's pages register and sign for zazzcat.com, and edit through zazzcat.com's own zeerah unless told otherwise", () => {
  for (const h of ["zazzcat.com", "ZAZZCAT.com", "app.zazzcat.com"]) assert.equal(f.pagePasskeyRp(h), "zazzcat.com", h);
  for (const h of ["cyberspace-explorer.com", "notzazzcat.com", "localhost", "", undefined]) assert.equal(f.pagePasskeyRp(h), null, String(h));
  assert.equal(f.defaultZeerahService({ protocol: "https:", hostname: "zazzcat.com" }), "https://zazzcat.com/apps/zeerah");
  for (const loc of [{ protocol: "https:", hostname: "cyberspace-explorer.com" }, { protocol: "http:", hostname: "zazzcat.com" }, { protocol: "file:", hostname: "" }, null]) assert.equal(f.defaultZeerahService(loc), null);
  const prepared = { challenge: "AQID", rpId: "icelander.net", allowCredentials: [{ type: "public-key", id: "BAUG" }] };
  const onZ = f.passkeyRequest(prepared, "zazzcat.com").publicKey;
  assert.equal(onZ.rpId, "zazzcat.com", "zazzcat.com's own, whatever the service says");
  assert.deepEqual(plain(onZ.allowCredentials.map((c) => [...c.id])), [[4, 5, 6]], "the passkeys the service's prepare names");
  assert.equal(f.passkeyRequest(prepared, "cyberspace-explorer.com").publicKey.rpId, "icelander.net");
});

test("a signing passkey is asked for as ES256 with user verification, for the user id at the site", () => {
  const challenge = new Uint8Array([9, 9]);
  const o = f.passkeyCreation("u-ann", "zazzcat.com", challenge).publicKey;
  assert.deepEqual(plain(o.rp), { id: "zazzcat.com", name: "zazzcat" });
  assert.deepEqual([...o.user.id], [...new TextEncoder().encode("u-ann")]);
  assert.equal(o.user.name, "u-ann");
  assert.deepEqual(plain(o.pubKeyCredParams), [{ type: "public-key", alg: -7 }]);
  assert.deepEqual(plain(o.authenticatorSelection), { userVerification: "required", residentKey: "preferred", requireResidentKey: false });
  assert.equal(o.challenge, challenge);
  assert.deepEqual(plain(f.passkeyCreation("u-ann", "cyberspace-explorer.com", challenge).publicKey.rp), { id: "cyberspace-explorer.com", name: "zspace" });
  for (const bad of ["", "a b", "x".repeat(65), null]) assert.throws(() => f.passkeyCreation(bad, "zazzcat.com", challenge), String(bad));
  assert.deepEqual(plain(f.passkeyOrigins("zazzcat.com", "https://zazzcat.com")), ["https://zazzcat.com"]);
  assert.deepEqual(plain(f.passkeyOrigins("cyberspace-explorer.com", "https://cyberspace-explorer.com")), ["https://cyberspace-explorer.com"]);
});

// Just enough CBOR to write an attestation object by hand: a map of text or number keys to text, numbers, bytes or maps.
function cbor(v) {
  const head = (major, n) => (n < 24 ? [major << 5 | n] : n < 256 ? [major << 5 | 24, n] : [major << 5 | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") { const b = [...new TextEncoder().encode(v)]; return [...head(3, b.length), ...b]; }
  if (v instanceof Uint8Array) return [...head(2, v.length), ...v];
  const entries = v instanceof Map ? [...v] : Object.entries(v);
  return [...head(5, entries.length), ...entries.flatMap(([k, x]) => [...cbor(k), ...cbor(x)])];
}
const sha256 = (text) => new Uint8Array(createHash("sha256").update(text).digest());
/** An attestation object as an authenticator makes one ("none" format), for a key pair made here. */
async function attestation({ rpId = "zazzcat.com", flags = 0x45, credentialId = new Uint8Array([7, 7, 7, 7]), cose } = {}) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const x = new Uint8Array(Buffer.from(jwk.x, "base64url")), y = new Uint8Array(Buffer.from(jwk.y, "base64url"));
  const key = cose ?? new Map([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]);
  const auth = new Uint8Array([...sha256(rpId), flags, 0, 0, 0, 0, ...new Uint8Array(16), credentialId.length >> 8, credentialId.length & 255, ...credentialId, ...cbor(key)]);
  return { pair, x, y, credentialId, object: new Uint8Array(cbor(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", auth]]))) };
}

test("a registration's public key comes out of its attestation as the SEC1 point, with its credential id", async () => {
  const a = await attestation();
  const reg = f.passkeyRegistration(a.object);
  assert.equal(reg.publicKey, Buffer.from([4, ...a.x, ...a.y]).toString("base64url"));
  assert.equal(reg.credentialId, "BwcHBw");
  assert.deepEqual([...reg.rpIdHash], [...sha256("zazzcat.com")]);
  assert.equal(reg.flags, 0x45);
  assert.equal(f.passkeyRegistration(a.object.buffer).publicKey, reg.publicKey, "an ArrayBuffer, as the browser gives it");
  // The key it gives is the passkey's: a signature by the pair verifies against it.
  const signed = new TextEncoder().encode("signed text");
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, a.pair.privateKey, signed);
  const imported = await crypto.subtle.importKey("raw", Buffer.from(reg.publicKey, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, imported, sig, signed));
});

// Registrations that must be refused, made before the tests run.
const refused = {
  whole: await attestation(),
  noUv: await attestation({ flags: 0x41 }),
  noAt: await attestation({ flags: 0x05 }),
  rs256: await attestation({ cose: new Map([[1, 3], [3, -257], [-1, new Uint8Array(4)], [-2, new Uint8Array([1, 0, 1])]]) }),
  short: await attestation({ cose: new Map([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(31)], [-3, new Uint8Array(32)]]) }),
};

test("a registration without presence and user verification, without a credential, or with another kind of key is refused", async () => {
  assert.throws(() => f.passkeyRegistration(refused.noUv.object), /user verification/);
  assert.throws(() => f.passkeyRegistration(refused.noAt.object), /no credential/);
  assert.throws(() => f.passkeyRegistration(refused.rs256.object), /not an ES256/);
  assert.throws(() => f.passkeyRegistration(refused.short.object), /not an ES256/);
  assert.throws(() => f.passkeyRegistration(new Uint8Array(cbor({ fmt: "none" }))), /no authenticator data/);
  assert.throws(() => f.passkeyRegistration(refused.whole.object.slice(0, 100)), /ends early|too short/);
  assert.throws(() => f.cborItem(new Uint8Array([0xf9, 0, 0])), /doesn't read/);
  assert.deepEqual(plain(f.cborItem(new Uint8Array([0x83, 0xf5, 0xf4, 0xf6])).value), [true, false, null]);
  assert.equal(f.cborItem(new Uint8Array([0x1a, 0xff, 0, 0, 1])).value, 0xff000001);
  assert.equal(f.cborItem(new Uint8Array([0x39, 1, 0])).value, -257);
});

test("a real passkey (Chrome's virtual authenticator at zazzcat.com) gives the entry the page showed, and its key verifies the passkey's assertion", async () => {
  const fx = JSON.parse(await readFile(new URL("./fixtures/passkey/zazzcat.json", import.meta.url), "utf8"));
  const reg = f.passkeyRegistration(Buffer.from(fx.attestationObject, "base64url"));
  assert.equal(reg.credentialId, fx.rawId);
  assert.deepEqual([...reg.rpIdHash], [...sha256("zazzcat.com")]);
  const entry = f.contributorEntry(fx.userId, { ...reg, rpId: fx.rpId, origins: f.passkeyOrigins(fx.rpId, fx.origin) });
  assert.deepEqual(plain(entry), fx.entry);
  assert.deepEqual(Object.keys(entry), ["id", "kind", "roles", "keys"]);
  assert.deepEqual(Object.keys(entry.keys[0]), ["alg", "public_key", "rp_id", "origins", "credential_id"], "zizd's Key, field for field");
  assert.deepEqual(plain(entry), { id: "u-ann", kind: "person", roles: [], keys: [{ alg: "webauthn-es256", public_key: reg.publicKey, rp_id: "zazzcat.com", origins: ["https://zazzcat.com"], credential_id: fx.rawId }] });
  // What zizd's core checks for a signed edit (webauthn.rs): the signature over authenticator data and the client data's hash.
  const auth = Buffer.from(fx.assertion.authenticatorData, "base64url"), client = Buffer.from(fx.assertion.clientDataJSON, "base64url");
  assert.deepEqual([...auth.subarray(0, 32)], [...sha256("zazzcat.com")]);
  assert.equal(JSON.parse(client).origin, "https://zazzcat.com");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: Buffer.from(reg.publicKey, "base64url").subarray(1, 33).toString("base64url"), y: Buffer.from(reg.publicKey, "base64url").subarray(33).toString("base64url") }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.concat([auth, sha256(client)]), key, Buffer.from(fx.assertion.signature, "base64url")));
});
