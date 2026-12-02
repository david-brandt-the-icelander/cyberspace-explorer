// zspace as a service: serves the page, signs readers in with GitHub (OAuth 2.0 code flow with PKCE) and reads GitHub
// for them. The access token never reaches the page: it is kept in an encrypted HttpOnly cookie and added to the GitHub
// calls here. No dependencies; runs in Workers and Node. space.js adds the crawler's side: /admin for the owner,
// /api/space for the page and /crawler for site owners.
//
// One Worker, two addresses (decision zazzcat-home): PUBLIC_URL, https://zazzcat.com/apps/zspace, where every z* app lives
// under zazzcat.com/apps/<name>, and the old one, LEGACY_URLS, https://cyberspace-explorer.com at the root of its own host.
// Each address is an origin and a base path; every route below is served under the base of the address it was asked at,
// and its cookies are scoped to that base (Path=/apps/zspace on zazzcat.com).
//
// Who the reader is, is icelander.net's login service (the vendored library in vendor/icelander-auth, app "explorer",
// routes under <base>/identity/auth, cookie explorer_identity), whose callback is the address's own. With REQUIRE_SIGN_IN
// set to "true" (wrangler.jsonc) the page and the GitHub routes need that sign-in; the GitHub OAuth App (one per address,
// as GitHub allows one callback per app) is only there to read repositories (the optional "connect your repositories"
// step), and its explorer_session cookie is unchanged. /admin always needs that sign-in and the login service's role
// explorer:admin (space.js).
import { createAuth } from "./vendor/icelander-auth/index.js";
import { spaceRoutes } from "./space.js";

// The routes of the login service's sign-in, under an address's base.
export const IDENTITY_PATH = "/identity/auth";
const SESSION = "explorer_session", PENDING = "explorer_oauth";
const signInRequired = (env) => env.REQUIRE_SIGN_IN === "true";
const SESSION_DAYS = 7;

/** The addresses the app is served at, canonical first: { origin, base, canonical } each, base without a trailing slash. */
function addresses(env) {
  const raw = [[env.PUBLIC_URL, true], ...String(env.LEGACY_URLS ?? "").split(",").map((s) => [s, false])];
  const out = [];
  for (const [text, canonical] of raw) {
    try {
      const u = new URL(String(text ?? "").trim());
      out.push({ origin: u.origin, base: u.pathname.replace(/\/+$/, ""), canonical });
    } catch { /* not set */ }
  }
  return out;
}

/**
 * Where a request is: the address it was asked at, { origin, base, canonical }, or null for a path of one of the app's
 * hosts outside the app. A host that is none of them (wrangler dev, the tests) is served at its root, or under
 * PUBLIC_URL's path when the request is under it.
 */
export function mountOf(url, env = {}) {
  const list = addresses(env);
  const under = (base) => base === "" || url.pathname === base || url.pathname.startsWith(`${base}/`);
  const hit = list.filter((a) => a.origin === url.origin && under(a.base)).sort((a, b) => b.base.length - a.base.length)[0];
  if (hit) return hit;
  if (list.some((a) => a.origin === url.origin)) return null;
  const pub = list.find((a) => a.canonical);
  return { origin: url.origin, base: pub && pub.base && under(pub.base) ? pub.base : "", canonical: false };
}

/** The GitHub OAuth App of an address: ZSPACE_GITHUB_CLIENT_ID and _SECRET for PUBLIC_URL's, GITHUB_CLIENT_ID and _SECRET for the rest. */
export const githubApp = (mount, env) => (mount.canonical
  ? { id: env.ZSPACE_GITHUB_CLIENT_ID, secret: env.ZSPACE_GITHUB_CLIENT_SECRET }
  : { id: env.GITHUB_CLIENT_ID, secret: env.GITHUB_CLIENT_SECRET });

const identities = new Map();
/** The login service's sign-in at a base: routes under <base>/identity/auth, the cookie scoped to the base, callback <origin><base>/identity/auth/callback. */
export function identityFor(base) {
  if (!identities.has(base)) identities.set(base, createAuth({ app: "explorer", cookie: "explorer_identity", basePath: `${base}${IDENTITY_PATH}`, cookiePath: base || "/", home: `${base}/` }));
  return identities.get(base);
}

const enc = new TextEncoder(), dec = new TextDecoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const random = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function aesKey(secret) {
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`explorer-session:${secret}`)), "AES-GCM", false, ["encrypt", "decrypt"]);
}
/** Encrypts and authenticates a JSON value for the cookie. */
export async function seal(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), enc.encode(JSON.stringify(value)));
  return `${b64u(iv)}.${b64u(ct)}`;
}
/** The value inside a sealed cookie, or null for anything forged, damaged or sealed with another secret. */
export async function unseal(text, secret) {
  try {
    const [iv, ct] = text.split(".");
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, await aesKey(secret), unb64u(ct))));
  } catch { return null; }
}

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") ?? "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}
/** A Set-Cookie value, scoped to a path of the address (its base, or /). */
export const setCookie = (name, value, { path, maxAge } = {}) =>
  `${name}=${value}; Path=${path}; HttpOnly; Secure; SameSite=Lax${maxAge === undefined ? "" : `; Max-Age=${maxAge}`}`;
const clear = (name, path) => setCookie(name, "", { path, maxAge: 0 });
/** The Path of an address's cookies: its base, or / at the root of a host. */
const cookiePath = (m) => m.base || "/";
/** The page of an address: <base>/. */
const homeOf = (m) => `${m.base}/`;

const configured = (m, env) => { const g = githubApp(m, env); return !!(g.id && g.secret && env.SESSION_SECRET); };

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "private, no-store", "x-content-type-options": "nosniff", ...headers },
});
function redirect(location, cookiesToSet = []) {
  const h = new Headers({ location, "cache-control": "private, no-store" });
  for (const c of cookiesToSet) h.append("set-cookie", c);
  return new Response(null, { status: 303, headers: h });
}

/** Only a path of this app at this address (its origin, under its base), so a sign-in can't be used to send anyone elsewhere. */
export function safeReturn(raw, site, base = "") {
  const home = `${base}/`;
  try {
    const u = new URL(raw ?? home, site);
    if (u.origin !== new URL(site).origin) return home;
    if (base && u.pathname !== base && !u.pathname.startsWith(`${base}/`)) return home;
    return u.pathname + u.search;
  } catch { return home; }
}

async function session(request, env, m) {
  if (!configured(m, env)) return null;
  const sealed = cookies(request)[SESSION];
  const s = sealed && (await unseal(sealed, env.SESSION_SECRET));
  return s && s.x > Date.now() && s.t ? s : null;
}

/** GitHub's callback for an address: <origin><base>/auth/github/callback, the one its OAuth App has registered. */
export const githubCallback = (m) => `${m.origin}${m.base}/auth/github/callback`;

async function start(request, env, m) {
  if (!configured(m, env)) return json({ error: "Sign-in with GitHub is not set up on this server." }, 503);
  const url = new URL(request.url);
  const state = random(16), verifier = random(32);
  const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
  const ret = safeReturn(url.searchParams.get("return"), m.origin, m.base);
  const pending = await seal({ state, verifier, ret, x: Date.now() + 10 * 60_000 }, env.SESSION_SECRET);
  const auth = new URL("https://github.com/login/oauth/authorize");
  auth.search = new URLSearchParams({
    client_id: githubApp(m, env).id,
    redirect_uri: githubCallback(m),
    // Reading a reader's public repositories needs no scope; private ones need `repo` (GitHub has nothing narrower).
    scope: url.searchParams.get("private") === "1" ? "repo" : "",
    state, code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return redirect(auth.toString(), [setCookie(PENDING, pending, { path: `${m.base}/auth`, maxAge: 600 })]);
}

async function callback(request, env, fetcher, m) {
  if (!configured(m, env)) return json({ error: "Sign-in with GitHub is not set up on this server." }, 503);
  const url = new URL(request.url), app = githubApp(m, env), home = homeOf(m);
  const sealed = cookies(request)[PENDING];
  const pending = sealed && (await unseal(sealed, env.SESSION_SECRET));
  const gone = [clear(PENDING, `${m.base}/auth`)];
  if (!pending || pending.x < Date.now() || !url.searchParams.get("state") || url.searchParams.get("state") !== pending.state) {
    return redirect(`${home}?signin=failed`, gone);
  }
  const code = url.searchParams.get("code");
  if (!code) return redirect(`${pending.ret}${pending.ret.includes("?") ? "&" : "?"}signin=denied`, gone);
  const res = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "cyberspace-explorer" },
    body: JSON.stringify({ client_id: app.id, client_secret: app.secret, code, redirect_uri: githubCallback(m), code_verifier: pending.verifier }),
  });
  const got = res.ok ? await res.json().catch(() => ({})) : {};
  if (!got.access_token) return redirect(`${home}?signin=failed`, gone);
  const me = await fetcher("https://api.github.com/user", { headers: { authorization: `Bearer ${got.access_token}`, accept: "application/vnd.github+json", "user-agent": "cyberspace-explorer" } });
  const who = me.ok ? await me.json().catch(() => ({})) : {};
  if (!who.login) return redirect(`${home}?signin=failed`, gone);
  const value = await seal({ t: got.access_token, l: who.login, a: who.avatar_url ?? "", x: Date.now() + SESSION_DAYS * 864e5 }, env.SESSION_SECRET);
  return redirect(pending.ret, [...gone, setCookie(SESSION, value, { path: cookiePath(m), maxAge: SESSION_DAYS * 86400 })]);
}

async function me(request, env, m) {
  if (!configured(m, env)) return json({ configured: false });
  const s = await session(request, env, m);
  return json({ configured: true, user: s ? { login: s.l, avatar: s.a } : null });
}

function signOut(request, m) {
  // Only from this app's own page, so another site can't sign a reader out.
  if (request.method !== "POST" || request.headers.get("origin") !== m.origin) return json({ error: "Sign out from the page." }, 403);
  return json({ ok: true }, 200, { "set-cookie": clear(SESSION, cookiePath(m)) });
}

/** What the page may ask GitHub for through the server: reading, and only what it needs. */
const ALLOWED = [
  /^user$/, /^user\/repos$/,
  /^repos\/[^/]+\/[^/]+$/,
  /^repos\/[^/]+\/[^/]+\/git\/trees\/[^/]+$/,
  /^repos\/[^/]+\/[^/]+\/contents\/.+$/,
];
export const allowedPath = (path) => !path.split("/").some((seg) => { try { return decodeURIComponent(seg) === ".." || decodeURIComponent(seg) === "."; } catch { return true; } }) && ALLOWED.some((re) => re.test(path));

async function proxy(request, env, path, fetcher, m) {
  if (request.method !== "GET") return json({ error: "Read only." }, 405, { allow: "GET" });
  const s = await session(request, env, m);
  if (!s) return json({ error: "Not signed in." }, 401);
  if (!allowedPath(path)) return json({ error: "Not a path this server reads." }, 404);
  const url = new URL(request.url);
  const raw = request.headers.get("accept") === "application/vnd.github.raw";
  const res = await fetcher(`https://api.github.com/${path}${url.search}`, {
    headers: { authorization: `Bearer ${s.t}`, accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json", "user-agent": "cyberspace-explorer", "x-github-api-version": "2022-11-28" },
  });
  const headers = { "content-type": res.headers.get("content-type") ?? "application/octet-stream", "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
  for (const h of ["x-ratelimit-remaining", "x-ratelimit-reset"]) if (res.headers.get(h)) headers[h] = res.headers.get(h);
  // A revoked or expired token: forget it, so the page offers a fresh sign-in.
  if (res.status === 401) headers["set-cookie"] = clear(SESSION, cookiePath(m));
  return new Response(res.body, { status: res.status, headers });
}

/** The Worker's fetch handler, for the page's source text; `pages` holds the admin page and the rendered protocol. */
export function createHandler(html, fetcher = (...a) => fetch(...a), pages = {}) {
  return async function handle(request, env = {}) {
    const url = new URL(request.url);
    const m = mountOf(url, env);
    if (!m) return new Response("Not found", { status: 404 });
    // The bare base, /apps/zspace, is the page's address without its slash: the page's relative addresses need the slash.
    if (m.base && url.pathname === m.base) return new Response(null, { status: 308, headers: { location: `${m.base}/${url.search}`, "cache-control": "no-cache" } });
    // The route inside the app: the path after the base.
    const path = url.pathname.slice(m.base.length).replace(/\/+$/, "") || "/";
    const identity = identityFor(m.base);
    // The login service's routes: <base>/identity/auth/sign-in, /callback, /sign-out, /me.
    if (path === IDENTITY_PATH || path.startsWith(`${IDENTITY_PATH}/`)) {
      const answered = await identity.handle(request, env);
      if (answered) return answered;
    }
    // Signed in to icelander.net, or not: asked only when the owner has turned it on (REQUIRE_SIGN_IN).
    const who = signInRequired(env) ? await identity.currentUser(request, env) : true;
    if (path === "/" || path === "/index.html") {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
      if (!who) return new Response(null, { status: 302, headers: { location: identity.signInPath(url.pathname + url.search), "cache-control": "no-store" } });
      return new Response(request.method === "HEAD" ? null : html, { headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": signInRequired(env) ? "private, no-store" : "no-cache",
        "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin",
      } });
    }
    if (path === "/auth/me") return me(request, env, m);
    if (path === "/auth/github/start") return who ? start(request, env, m) : redirect(identity.signInPath(url.pathname + url.search));
    if (path === "/auth/github/callback") return who ? callback(request, env, fetcher, m) : redirect(`${homeOf(m)}?signin=failed`);
    if (path === "/auth/sign-out") return signOut(request, m);
    if (path.startsWith("/api/github/")) return !who ? json({ error: "Sign in to icelander.net first." }, 401) : proxy(request, env, path.slice("/api/github/".length), fetcher, m);
    // The crawler's routes. /admin asks the login service whatever REQUIRE_SIGN_IN says: `who` is only true when it is off.
    const user = async () => (who === true ? identity.currentUser(request, env) : who);
    const crawled = await spaceRoutes(request, env, { path, base: m.base, signedIn: !!who, user, signIn: (p) => identity.signInPath(`${m.base}${p}`), site: m.origin, pages });
    if (crawled) return crawled;
    return new Response("Not found", { status: 404 });
  };
}
