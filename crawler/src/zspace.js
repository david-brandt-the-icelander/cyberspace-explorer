// The zspace standard as the crawler meets it (docs/standard): the entry document it writes, where documents are kept, and what it reads of one.

/** The version and draft the crawler writes, and the drafts it reads in a site's entry document. */
export const ZSPACE = 1, DRAFT = 7, READS = [6, 7];
/** The entry document's name at the root of a space's files, whatever it was called where it was found. */
export const ENTRY = "zspace.json";
/** Where a repository keeps its entry document, and where a website does. */
export const REPO_ENTRY = ".zazzcat-com/zspace.json";
export const WELL_KNOWN = "/.well-known/zazzcat-com/zspace.json";

/** The path a document is kept at, from the entry document: <area>/<id>.json, the root area's directly. */
export function docFile(doc) {
  const id = doc.id ?? doc.kind;
  return doc.area === "." || doc.area == null ? `${id}.json` : `${doc.area}/${id}.json`;
}

/** The entry document for documents kept in files (paths from the entry document), in a fixed order. */
export function entryOf({ name, description, files, noAi = [] }) {
  const out = { zspace: ZSPACE, draft: DRAFT, name: String(name).slice(0, 200) || "zspace" };
  if (description) out.description = description;
  out.documents = [...files].sort().map((file) => ({ file }));
  if (noAi.length) out.noAi = noAi;
  return out;
}

/** The files a zspace's entry document names, as paths from it, and whether it holds documents of its own (embedded). Directories are listed by the caller. */
export function documentsOf(entry) {
  const d = entry?.documents;
  if (Array.isArray(d)) return { files: d.filter((e) => typeof e?.file === "string" && !e.file.startsWith("/") && !e.file.split("/").includes("..")).map((e) => e.file), embedded: d.filter((e) => e && e.kind).length, directory: null };
  if (d && typeof d.directory === "string" && !d.directory.startsWith("/") && !d.directory.split("/").includes("..")) return { files: [], embedded: 0, directory: d.directory.replace(/\/+$/, "") };
  return { files: [], embedded: 0, directory: null };
}
