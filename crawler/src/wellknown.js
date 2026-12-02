// /.well-known/zazzcat-com/zspace.json: the entry document of a cooperating website's zspace, which tells the crawler what to show (docs/standard).

import { ZSPACE, READS, WELL_KNOWN, documentsOf } from "./zspace.js";

export { WELL_KNOWN };
const RELATIONS = new Set(["subsidiary", "parent", "sibling", "partner", "same-owner", "service", "source", "other"]);
const MAX_FILES = 500, MAX_RELATED = 50;

/** Whether a declaration gives documents of its own, so nothing about the site is inferred. */
export const givesViews = (d) => !!d?.documents && (d.documents.files.length > 0 || d.documents.embedded > 0);

/**
 * Checks a site's entry document and returns what it declares, or { error } saying what is wrong with it. `origin` is the site it came from.
 * `documents` holds the files it names (paths from the entry document) and how many documents it embeds; a website cannot be listed, so a directory is an error.
 */
export function readDeclaration(data, origin) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { error: "not a JSON object" };
  if (data.zspace !== ZSPACE) return { error: `zspace must be ${ZSPACE}` };
  if (!READS.includes(data.draft)) return { error: `draft ${data.draft} is not a draft this crawler reads (it reads drafts ${READS.join(" and ")})` };
  const docs = documentsOf(data);
  if (docs.directory) return { error: "a website cannot be listed, so its documents are embedded or named by file" };
  const out = {
    name: typeof data.name === "string" ? data.name.slice(0, 200) : null, entry: data, related: [], noAi: [],
    documents: { files: docs.files.slice(0, MAX_FILES), embedded: docs.embedded },
  };
  // A file with no documents still counts: its related addresses and noAi sections apply while the crawler infers the site's views.
  for (const r of Array.isArray(data.related) ? data.related.slice(0, MAX_RELATED) : []) {
    const url = r?.location;
    if (typeof url !== "string") continue;
    let abs;
    try { abs = new URL(url, origin).href; } catch { continue; }
    if (!/^https?:\/\//.test(abs)) continue;
    out.related.push({ url: abs, relation: RELATIONS.has(r?.relation) ? r.relation : "other" });
  }
  for (const p of Array.isArray(data.noAi) ? data.noAi.slice(0, 200) : []) if (typeof p === "string" && p.startsWith("/")) out.noAi.push(p);
  return out;
}

/** Whether a path falls under one of the sections a site asked the AI step not to read. */
export const noAi = (declaration, path) => !!declaration?.noAi?.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : p + "/"));
