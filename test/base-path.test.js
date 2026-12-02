// zspace at two addresses (decision zazzcat-home): https://zazzcat.com/apps/zspace (PUBLIC_URL), every route under the base
// path with cookies scoped to it, and https://cyberspace-explorer.com (LEGACY_URLS) at the root of its host; each with its
// own GitHub OAuth App and its own callback for icelander.net's sign-in.

import test from "node:test";
import assert from "node:assert/strict";
import { createHandler, mountOf, githubApp, githubCallback, safeReturn } from "../worker/app.js";
import { addressId } from "../crawler/src/address.js";
import * as store from "../crawler/src/store.js";
import { d1, r2, queue } from "../crawler/test/fakes.js";

const Z = "https://zazzcat.com", BASE = "/apps/zspace", APP = `${Z}${BASE}`, OLD = "https://cyberspace-explorer.com";
const JWKS = JSON.stringify({ keys: [{ kty: "OKP", crv: "Ed25519", kid: "k2026a", x: "WIEomi0LTalJvQndhD7abl8ty3YcliQ0vEz4XjLXayc" }] });
const PAD = "s".repeat(24);
const person = (name, roles) => ({ id: `a-${name}`, email: `${name}@example.com`, emails: [`${name}@example.com`], name, picture: null, roles: ["explorer:play", ...roles], via: "provider" });
const people = { owner: person("owner", ["explorer:admin"]), someone: person("someone", []) };
const ACCOUNTS = { session: async (value, app) => (app === "explorer" ? people[value.slice(PAD.length)] ?? null : null), signOut: async () => {} };
const fresh = (extra = {}) => ({
  PUBLIC_URL: APP, LEGACY_URLS: OLD, SESSION_SECRET: "s3cret-s3cret", ACCOUNTS, ACCOUNTS_JWKS: JWKS,
  GITHUB_CLIENT_ID: "old-cid", GITHUB_CLIENT_SECRET: "old-sec", ZSPACE_GITHUB_CLIENT_ID: "z-cid", ZSPACE_GITHUB_CLIENT_SECRET: "z-sec",
  DB: d1(), SPACE: r2(), SCANS: queue(), ...extra,
});
const calls = [];
const fakeFetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  if (String(url) === "https://github.com/login/oauth/access_token") return Response.json({ access_token: "gho_token" });
  if (String(url) === "https://api.github.com/user") return Response.json({ login: "octo", avatar_url: "" });
  return Response.json({ ok: String(url) });
};
const handle = createHandler("<html>page</html>", fakeFetch, { admin: "<html>admin</html>", protocol: "<html>protocol</html>" });
const call = (env, url, { method = "GET", body, login, cookie, origin } = {}) => handle(new Request(url, {
  method, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
  headers: { ...(login ? { cookie: `explorer_identity=${PAD}${login}` } : cookie ? { cookie } : {}), ...(origin ? { origin } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
}), env);
const cookieOf = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
const location = (res) => res.headers.get("location");

test("the address of a request: zazzcat.com under /apps/zspace, cyberspace-explorer.com at its root, nothing else of zazzcat.com", () => {
  const env = fresh();
  assert.deepEqual(mountOf(new URL(`${APP}/auth/me`), env), { origin: Z, base: BASE, canonical: true });
  assert.deepEqual(mountOf(new URL(`${APP}`), env), { origin: Z, base: BASE, canonical: true });
  assert.deepEqual(mountOf(new URL(`${OLD}/api/space`), env), { origin: OLD, base: "", canonical: false });
  for (const other of [`${Z}/`, `${Z}/apps/zeerah/v1/me`, `${Z}/apps/zspacex`]) assert.equal(mountOf(new URL(other), env), null, other);
  assert.deepEqual(mountOf(new URL("http://localhost:8787/auth/me"), env), { origin: "http://localhost:8787", base: "", canonical: false });
  assert.deepEqual(mountOf(new URL("http://localhost:8787/apps/zspace/auth/me"), env), { origin: "http://localhost:8787", base: BASE, canonical: false });
  assert.deepEqual(mountOf(new URL("http://localhost:8787/x"), {}), { origin: "http://localhost:8787", base: "", canonical: false });
});

test("each address has its own GitHub OAuth App and callback", () => {
  const env = fresh();
  const z = mountOf(new URL(`${APP}/`), env), old = mountOf(new URL(`${OLD}/`), env);
  assert.deepEqual(githubApp(z, env), { id: "z-cid", secret: "z-sec" });
  assert.deepEqual(githubApp(old, env), { id: "old-cid", secret: "old-sec" });
  assert.equal(githubCallback(z), "https://zazzcat.com/apps/zspace/auth/github/callback");
  assert.equal(githubCallback(old), "https://cyberspace-explorer.com/auth/github/callback");
});

test("the page: at <base>/ and <base>/index.html; the bare base gets its slash; other paths of zazzcat.com are not this app's", async () => {
  const env = fresh();
  for (const p of [`${APP}/`, `${APP}/index.html`, `${OLD}/`, `${OLD}/index.html`]) {
    const r = await call(env, p);
    assert.equal(r.status, 200, p);
    assert.equal(await r.text(), "<html>page</html>");
  }
  const bare = await call(env, `${APP}?url=https://github.com/o/r`);
  assert.equal(bare.status, 308);
  assert.equal(location(bare), "/apps/zspace/?url=https://github.com/o/r");
  for (const p of [`${Z}/apps/zspacex`, `${Z}/apps/zeerah`, `${APP}/nothing`, `${Z}/auth/me`]) assert.equal((await call(env, p)).status, 404, p);
});

test("/auth/me at each address answers for that address's OAuth App", async () => {
  assert.deepEqual(await (await call(fresh(), `${APP}/auth/me`)).json(), { configured: true, user: null });
  const onlyOld = fresh({ ZSPACE_GITHUB_CLIENT_ID: undefined, ZSPACE_GITHUB_CLIENT_SECRET: undefined });
  assert.deepEqual(await (await call(onlyOld, `${APP}/auth/me`)).json(), { configured: false }, "zazzcat.com waits for its own OAuth App");
  assert.deepEqual(await (await call(onlyOld, `${OLD}/auth/me`)).json(), { configured: true, user: null }, "cyberspace-explorer.com keeps working");
  assert.equal((await call(onlyOld, `${APP}/auth/github/start`)).status, 503);
});

test("GitHub sign-in under /apps/zspace: its client, its callback, cookies scoped to the base, the return kept inside the app", async () => {
  const env = fresh();
  const start = await call(env, `${APP}/auth/github/start?return=${encodeURIComponent("/apps/zspace/?url=https://github.com/o/r")}`);
  const auth = new URL(location(start));
  assert.equal(auth.searchParams.get("client_id"), "z-cid");
  assert.equal(auth.searchParams.get("redirect_uri"), "https://zazzcat.com/apps/zspace/auth/github/callback");
  const pending = cookieOf(start, "explorer_oauth");
  assert.match(pending, /; Path=\/apps\/zspace\/auth;/);
  calls.length = 0;
  const done = await call(env, `${APP}/auth/github/callback?code=good&state=${auth.searchParams.get("state")}`, { cookie: pending.split(";")[0] });
  assert.equal(done.status, 303);
  assert.equal(location(done), "/apps/zspace/?url=https://github.com/o/r");
  const exchange = JSON.parse(calls[0].init.body);
  assert.equal(exchange.client_id, "z-cid");
  assert.equal(exchange.client_secret, "z-sec");
  assert.equal(exchange.redirect_uri, "https://zazzcat.com/apps/zspace/auth/github/callback");
  const session = cookieOf(done, "explorer_session");
  assert.match(session, /; Path=\/apps\/zspace;/);
  assert.match(cookieOf(done, "explorer_oauth"), /Path=\/apps\/zspace\/auth;.*Max-Age=0/);
  const me = await (await call(env, `${APP}/auth/me`, { cookie: session.split(";")[0] })).json();
  assert.equal(me.user.login, "octo");
  const proxied = await call(env, `${APP}/api/github/user`, { cookie: session.split(";")[0] });
  assert.equal(proxied.status, 200);
  assert.equal(calls.at(-1).url, "https://api.github.com/user");
  // A return outside the app (another app on zazzcat.com, or another host) comes back to the page instead.
  for (const bad of ["/apps/zeerah/", "/", "https://evil.example/apps/zspace/"]) {
    const s = await call(env, `${APP}/auth/github/start?return=${encodeURIComponent(bad)}`);
    const st = new URL(location(s)).searchParams.get("state");
    const d = await call(env, `${APP}/auth/github/callback?code=good&state=${st}`, { cookie: cookieOf(s, "explorer_oauth").split(";")[0] });
    assert.equal(location(d), "/apps/zspace/", bad);
  }
  const failed = await call(env, `${APP}/auth/github/callback?code=good&state=nope`);
  assert.equal(location(failed), "/apps/zspace/?signin=failed");
});

test("the old address is as it was: its own client and callback, cookies at /", async () => {
  const env = fresh();
  const start = await call(env, `${OLD}/auth/github/start`);
  const auth = new URL(location(start));
  assert.equal(auth.searchParams.get("client_id"), "old-cid");
  assert.equal(auth.searchParams.get("redirect_uri"), "https://cyberspace-explorer.com/auth/github/callback");
  assert.match(cookieOf(start, "explorer_oauth"), /; Path=\/auth;/);
  const done = await call(env, `${OLD}/auth/github/callback?code=good&state=${auth.searchParams.get("state")}`, { cookie: cookieOf(start, "explorer_oauth").split(";")[0] });
  assert.match(cookieOf(done, "explorer_session"), /; Path=\/;/);
  assert.equal(location(done), "/");
});

test("sign-out under the base: only from zazzcat.com's own pages, clearing the cookie at its path", async () => {
  const env = fresh();
  assert.equal((await call(env, `${APP}/auth/sign-out`, { method: "POST", origin: OLD })).status, 403);
  const ok = await call(env, `${APP}/auth/sign-out`, { method: "POST", origin: Z });
  assert.equal(ok.status, 200);
  assert.match(cookieOf(ok, "explorer_session"), /Path=\/apps\/zspace;.*Max-Age=0/);
});

test("icelander.net's sign-in: each address sends its own callback, and its cookies are scoped to the base", async () => {
  const env = fresh();
  const z = await call(env, `${APP}/identity/auth/sign-in?return=${encodeURIComponent("/apps/zspace/?url=x")}`);
  const to = new URL(location(z));
  assert.equal(to.searchParams.get("app"), "explorer");
  assert.equal(to.searchParams.get("callback"), "https://zazzcat.com/apps/zspace/identity/auth/callback");
  assert.equal(to.searchParams.get("return"), "/apps/zspace/?url=x");
  assert.match(cookieOf(z, "explorer_identity_state"), /Path=\/apps\/zspace\/identity\/auth;/);
  const old = new URL(location(await call(env, `${OLD}/identity/auth/sign-in?return=%2F`)));
  assert.equal(old.searchParams.get("callback"), "https://cyberspace-explorer.com/identity/auth/callback");
  const me = await (await call(env, `${APP}/identity/auth/me`, { login: "someone" })).json();
  assert.equal(me.user.id, "a-someone");
  assert.equal(me.signInUrl, "/apps/zspace/identity/auth/sign-in?return=%2Fapps%2Fzspace%2F");
  const out = await call(env, `${APP}/identity/auth/sign-out`, { method: "POST", login: "someone", origin: Z });
  assert.match(cookieOf(out, "explorer_identity"), /Path=\/apps\/zspace;/);
  assert.equal((await call(env, `${Z}/identity/auth/sign-in`)).status, 404, "zazzcat.com's root is not this app's");
});

test("with REQUIRE_SIGN_IN on, the page and the GitHub routes under the base send the reader to the base's sign-in", async () => {
  const env = fresh({ REQUIRE_SIGN_IN: "true" });
  const page = await call(env, `${APP}/?url=https://github.com/o/r`);
  assert.equal(page.status, 302);
  assert.equal(location(page), `/apps/zspace/identity/auth/sign-in?return=${encodeURIComponent("/apps/zspace/?url=https://github.com/o/r")}`);
  assert.equal((await call(env, `${APP}/?url=x`, { login: "someone" })).status, 200);
  assert.match(location(await call(env, `${APP}/auth/github/start`)), /^\/apps\/zspace\/identity\/auth\/sign-in\?return=%2Fapps%2Fzspace%2Fauth%2Fgithub%2Fstart/);
  assert.equal((await call(env, `${APP}/api/github/user`)).status, 401);
  assert.equal((await call(env, `${APP}/api/space?url=https://festi.is`)).status, 401);
});

test("/admin and its API under the base: the base's sign-in, the page, changes only from zazzcat.com", async () => {
  const env = fresh();
  const out = await call(env, `${APP}/admin`);
  assert.equal(out.status, 302);
  assert.equal(location(out), "/apps/zspace/identity/auth/sign-in?return=%2Fapps%2Fzspace%2Fadmin");
  const other = await call(env, `${APP}/admin`, { login: "someone" });
  assert.equal(other.status, 403);
  assert.match(await other.text(), /href="\/apps\/zspace\/"/);
  assert.equal(await (await call(env, `${APP}/admin`, { login: "owner" })).text(), "<html>admin</html>");
  assert.equal((await call(env, `${APP}/api/admin/state`, { login: "owner" })).status, 200);
  assert.equal((await call(env, `${APP}/api/admin/settings`, { method: "PUT", body: { pages_per_scan: 20 }, login: "owner", origin: OLD })).status, 403);
  assert.equal((await call(env, `${APP}/api/admin/settings`, { method: "PUT", body: { pages_per_scan: 20 }, login: "owner", origin: Z })).status, 200);
});

test("/api/space, its files, the approach and /crawler under the base", async () => {
  const env = fresh();
  const id = await addressId("https://festi.is");
  await store.addAddress(env.DB, { id, url: "https://festi.is", kind: "web", label: "Festi" });
  await env.SPACE.put(`space/${id}/index.json`, JSON.stringify({ source: "well-known", paths: ["component-diagram.json"], stale: [] }));
  await env.SPACE.put(`space/${id}/files/component-diagram.json`, JSON.stringify({ kind: "component" }));
  assert.equal((await (await call(env, `${APP}/api/space?url=https://festi.is`)).json()).id, id);
  assert.deepEqual(await (await call(env, `${APP}/api/space/${id}/files/component-diagram.json`)).json(), { kind: "component" });
  assert.equal((await call(env, `${APP}/api/space/${id}/approach`, { method: "POST", origin: OLD })).status, 403);
  assert.equal((await call(env, `${APP}/api/space/${id}/approach`, { method: "POST", origin: Z })).status, 200);
  assert.equal((await call(env, `${OLD}/api/space/${id}/approach`, { method: "POST", origin: OLD })).status, 200);
  assert.equal(await (await call(env, `${APP}/crawler`)).text(), "<html>protocol</html>");
  assert.equal((await call(env, `${Z}/crawler`)).status, 404);
});

test("a return path stays inside the app at its address", () => {
  assert.equal(safeReturn("/apps/zspace/?url=x", Z, BASE), "/apps/zspace/?url=x");
  assert.equal(safeReturn("/apps/zspace", Z, BASE), "/apps/zspace");
  for (const bad of ["/apps/zeerah/", "/apps/zspacex", "/", "https://evil.example/apps/zspace/", undefined]) assert.equal(safeReturn(bad, Z, BASE), "/apps/zspace/", String(bad));
  assert.equal(safeReturn("/?url=x", OLD), "/?url=x");
});
