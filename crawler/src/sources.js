// Two public sources beside a website's own pages: Certificate Transparency (the hostnames certificates were issued for) and Common Crawl
// (the interior of a site that keeps this crawler out, as the last public crawl saw it). Both are asked sparingly, through the fetcher: its honest
// user agent, its pause between requests to one host and its request budget apply. A lookup is kept and not repeated until it is old.

const DAY = 24 * 3600 * 1000;
export const CT_REFRESH_DAYS = 7, ARCHIVE_REFRESH_DAYS = 30;
const MAX_HOSTS = 200, MAX_ARCHIVE_URLS = 400, CRAWLS_TRIED = 2, SAMPLES = 3;

/** Whether a lookup made at `at` (an ISO time) is still young enough to keep, at `now` (ms). */
export const young = (at, days, now = Date.now()) => { const t = Date.parse(at ?? ""); return Number.isFinite(t) && now - t < days * DAY && t <= now; };

/** The names in crt.sh's JSON (an array of certificates, each with newline-separated `name_value`) that are the domain or under it, unique and sorted.
 *  crt.sh answers at length for big domains and the fetcher cuts a body at its limit, so a cut-off answer is read up to its last whole certificate. */
export function certificateNames(text, domain) {
  let list;
  try { list = JSON.parse(text); } catch {
    const cut = String(text).lastIndexOf("},");
    try { list = cut > 0 ? JSON.parse(`${text.slice(0, cut + 1)}]`) : null; } catch { list = null; }
  }
  if (!Array.isArray(list)) return null;
  const suffix = `.${domain}`, names = new Set();
  for (const c of list) {
    for (const raw of String(c?.name_value ?? "").split("\n")) {
      const n = raw.trim().toLowerCase().replace(/^\*\./, "");
      if ((n === domain || n.endsWith(suffix)) && /^[a-z0-9._-]+$/.test(n)) names.add(n);
    }
  }
  return [...names].sort();
}

/** The hostnames Certificate Transparency logs know under a registrable domain: { at, total, hosts } (hosts cut to the most we keep), or null. */
export async function certificateHosts(fetcher, domain) {
  const r = await fetcher.get(`https://crt.sh/?q=${encodeURIComponent("%." + domain)}&output=json&exclude=expired&deduplicate=Y`, { robots: false, headers: { accept: "application/json" } });
  if (r.status !== 200 || !r.text) return null;
  const names = certificateNames(r.text, domain);
  return names ? { at: new Date().toISOString(), total: names.length, hosts: names.slice(0, MAX_HOSTS) } : null;
}

/** Whether a front page's answer says the site keeps this crawler out: robots.txt disallows it, or the server refuses it. */
export const walledOff = (status) => status === "disallowed" || status === 401 || status === 403 || status === 451;

/** A Common Crawl timestamp (YYYYMMDDhhmmss) as an ISO date, or null. */
export const captureDate = (ts) => { const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(ts ?? "")); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };

/** The sections an index answer shows: each line of `text` is a JSON capture { url, timestamp }. Only pages of this host (www. apart), section by section. */
export function archiveSections(text, host, sectionOf, crawl) {
  const bare = (h) => h.toLowerCase().replace(/^www\./, "");
  const sections = {}, seen = new Set();
  let urls = 0;
  for (const line of String(text).split("\n")) {
    let c;
    try { c = JSON.parse(line); } catch { continue; }
    let u;
    try { u = new URL(c.url); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(host)) continue;
    const path = u.pathname + u.search;
    if (seen.has(path) || urls >= MAX_ARCHIVE_URLS) continue;
    seen.add(path);
    urls++;
    const sec = (sections[sectionOf(u.pathname)] ??= { urls: 0, newest: null, samples: [], archived: crawl });
    sec.urls++;
    const day = captureDate(c.timestamp);
    if (day && (!sec.newest || day > sec.newest)) sec.newest = day;
    if (sec.samples.length < SAMPLES) sec.samples.push(path);
  }
  return { urls, sections };
}

/**
 * The interior of a site as Common Crawl's latest crawls saw it, for a site that keeps this crawler out: { crawl, at, urls, sections }, or null.
 * It asks for the list of crawls once and the index of at most two of them (the newest first), for the pages that answered 200 as HTML.
 */
export async function archivedInterior(fetcher, host, sectionOf) {
  const info = await fetcher.json("https://index.commoncrawl.org/collinfo.json", { robots: false });
  const crawls = (Array.isArray(info.data) ? info.data : []).filter((c) => typeof c?.id === "string" && /^https:\/\/index\.commoncrawl\.org\//.test(c["cdx-api"] ?? "")).slice(0, CRAWLS_TRIED);
  for (const c of crawls) {
    const q = new URLSearchParams({ url: `${host}/*`, output: "json", fl: "url,timestamp", limit: String(MAX_ARCHIVE_URLS), filter: "=status:200" });
    q.append("filter", "=mime:text/html");
    const r = await fetcher.get(`${c["cdx-api"]}?${q}`, { robots: false, headers: { accept: "application/json" } });
    if (r.status !== 200 || !r.text) continue;
    const found = archiveSections(r.text, host, sectionOf, c.id);
    if (found.urls) return { crawl: c.id, at: new Date().toISOString(), ...found };
  }
  return null;
}
