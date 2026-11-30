"""Reference generator: the `.dev` files of a repository -> a zspace.

Usage: python3 dev.py <repository root> <name> <output> [--prefix P] [--directory] [--owner ID] [--description TEXT]

  <output>      the entry document to write, e.g. .zazzcat-com/zspace.json
  --prefix P    the folder the system's own root is below, when the `.dev` files
                cite paths from a larger repository's root (e.g. a subtree)
  --directory   write the directory form (one file per document, beside the
                entry document, in `parts/`) instead of embedding documents
  --description TEXT   the entry document's description
  --owner ID    your own id, which is yours alone: a field the standard does not
                name is renamed x-<ID>-<field>. Without it, such a field is an error

Every `.dev/*.json` file becomes a document (area = its folder, id = its kind or
state machine; a `folder` file becomes the `area` kind); `Actors/<name>.md` become
the `actor` view of the root; paths that named other `.dev` files become references;
a quality requirement's `area` is renamed `quality`; a Markdown link to a `.dev` file or
an actor file becomes a link to that document or record (`[text](api#use-case/x)`), and
a path to one written in a text becomes the reference. It needs the `jsonschema`
package, to find the fields the standard does not name.
"""
import json
import os
import posixpath
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

STANDARD = Path(__file__).resolve().parent.parent
ENTRY = json.loads((STANDARD / "zspace.schema.json").read_text())
DOCUMENT = json.loads((STANDARD / "document.schema.json").read_text())
REGISTRY = Registry().with_resources([(s["$id"], Resource.from_contents(s)) for s in (ENTRY, DOCUMENT)])
EMBEDDED = Draft202012Validator({"$ref": ENTRY["$id"] + "#/$defs/embeddedDocument"}, registry=REGISTRY)
SKIPPED = {".git", "node_modules", "dist", "build", "bin", "obj", ".wrangler", "__pycache__", "target"}
RENAME = {"folder": "area"}
MENTION = re.compile(r"((?:[A-Za-z0-9_.-]+/)*\.dev/[A-Za-z0-9_.-]+\.json|Actors/[A-Za-z0-9-]+\.md)(?:#([A-Za-z0-9_-]+))?")
REFERENCE_FIELDS = {"blocks", "blocked", "realizedBy", "items", "subject", "scope", "partOf", "relationships"}


def read_dev_files(root):
    found = {}
    for directory, subdirs, files in os.walk(root):
        subdirs[:] = sorted(d for d in subdirs if d not in SKIPPED)
        if Path(directory).name == ".dev":
            for name in sorted(files):
                if name.endswith(".json"):
                    path = Path(directory, name)
                    found[path.relative_to(root).as_posix()] = json.loads(path.read_text())
    return found


def without_prefix(node, prefix):
    """The same JSON with `prefix` taken off every path the files cite."""
    if not prefix:
        return node
    cut = lambda v: v[len(prefix):] if v.startswith(prefix) else ("." if v == prefix.rstrip("/") else v)
    if isinstance(node, list):
        return [without_prefix(x, prefix) if not isinstance(x, str) else x for x in node]
    if not isinstance(node, dict):
        return node
    out = {}
    for key, value in node.items():
        if key in ("path", "source", "folder", "diagram") and isinstance(value, str):
            out[key] = cut(value)
        elif key == "sources" and isinstance(value, list) and value and isinstance(value[0], str):
            out[key] = [cut(v) for v in value]
        else:
            out[key] = without_prefix(value, prefix)
    return out


def area_of(folder):
    return "." if folder in (".", "", None) else folder.rstrip("/")


class Converter:
    def __init__(self, files):
        self.files = files
        self.key = {p: (area_of(d.get("folder")), d["machine"] if d["kind"] == "state" else RENAME.get(d["kind"], d["kind"])) for p, d in files.items()}

    def document_ref(self, path):
        if path in self.key:
            return "{}#{}".format(*self.key[path])
        if path.startswith("Actors/"):
            return ".#actor"
        return None

    def reference(self, item):
        """{path, entityId} -> {ref}; a path that is not a document stays a locator."""
        base = self.document_ref(item["path"])
        out = {}
        if base is None:
            out["path"] = item["path"]
        else:
            record = Path(item["path"]).stem if base == ".#actor" else item.get("entityId")
            out["ref"] = base + (f"/{record}" if record else "")
        for key in ("relation", "description"):
            if key in item:
                out[key] = item[key]
        return out

    def relink(self, node, base=""):
        """A Markdown link to a `.dev` file or an actor file, as a link to the document or record: [text](area#id/record)."""
        def link(match):
            text, target = match.groups()
            path, _, fragment = target.partition("#")
            if re.match(r"[a-z][a-z0-9+.-]*:", path) or not path:
                return match.group(0)
            normal = posixpath.normpath(posixpath.join(base, path) if not path.startswith("/") else path[1:])
            if normal in self.key:
                return f"[{text}]({'{}#{}'.format(*self.key[normal])}{'/' + fragment if fragment else ''})"
            if normal.startswith("Actors/") and normal.endswith(".md"):
                return f"[{text}](.#actor/{Path(normal).stem})"
            return match.group(0)
        if isinstance(node, str):
            return MARKDOWN_LINK.sub(link, node)
        if isinstance(node, list):
            return [self.relink(x, base) for x in node]
        if isinstance(node, dict):
            return {k: self.relink(v, base) for k, v in node.items()}
        return node

    def mentions(self, node):
        """A path to a `.dev` file or an actor file, written in a text, as the zspace reference to that document or record."""
        def ref(match):
            path = match.group(1)
            if path.startswith("Actors/"):
                return ".#actor/" + Path(path).stem
            if path not in self.key:
                return match.group(0)
            return "{}#{}".format(*self.key[path]) + (f"/{match.group(2)}" if match.group(2) else "")
        if isinstance(node, str):
            return MENTION.sub(ref, node)
        if isinstance(node, list):
            return [self.mentions(x) for x in node]
        if isinstance(node, dict):
            return {k: self.mentions(v) for k, v in node.items()}
        return node

    def walk(self, node, under=None):
        if isinstance(node, list):
            return [self.walk(x, under) for x in node]
        if not isinstance(node, dict):
            return node
        out = {}
        for key, value in node.items():
            if key == "relatedViews":
                out[key] = [{"ref": "{}#{}".format(area_of(r["folder"]), self.key[r["path"]][1]), "relationship": r["relationship"]} for r in value if r["path"] in self.key]
            elif key == "actorDocument":
                out["actorRef"] = ".#actor/" + Path(value).stem
            elif key == "actor" and under in ("components", "nodes"):
                out["actor"] = ".#actor/" + Path(value).stem
            elif key == "folder" and under == "components":
                out["area"] = area_of(value)
            elif key == "diagram" and under == "components" and self.document_ref(value):
                out["diagram"] = self.document_ref(value)
            elif key in REFERENCE_FIELDS and isinstance(value, list) and value and isinstance(value[0], dict) and "path" in value[0]:
                out[key] = [self.reference(r) for r in value]
            elif key in REFERENCE_FIELDS and isinstance(value, dict) and "path" in value:
                out[key] = self.reference(value)
            else:
                out[key] = self.walk(value, key if key in ("components", "nodes") else under)
        return out

    def documents(self):
        for path, doc in self.files.items():
            area, ident = self.key[path]
            body = {k: v for k, v in doc.items() if k not in ("$schema", "kind", "folder", "schemaVersion")}
            kind = RENAME.get(doc["kind"], doc["kind"])
            out = {"kind": kind, "area": area}
            if ident != kind:
                out["id"] = ident
            out.update(self.walk(body))
            if kind == "quality-requirements":
                for entity in out["entities"]:
                    if "area" in entity:
                        entity["quality"] = entity.pop("area")
            yield out


def sources_in(evidence):
    """`path` (`symbol` …) in an actor file's Evidence line -> [{path, symbol}]."""
    pathlike = lambda t: ("/" in t and not t.startswith("/")) or re.search(r"\.(js|json|jsonc|html|css|md|cs|py|rs|ts)$", t)
    tokens, out = re.findall(r"`([^`]+)`", evidence), []
    for i, token in enumerate(tokens):
        if pathlike(token):
            after = tokens[i + 1] if i + 1 < len(tokens) and not pathlike(tokens[i + 1]) else None
            out.append({"path": token, "symbol": after or Path(token).name})
    return out


def actors(root, converter):
    records, sources, related = [], [], {}
    folder = Path(root, "Actors")
    for path in sorted(folder.glob("*.md")) if folder.is_dir() else []:
        text = path.read_text()
        section = lambda h: [l.strip("-* ").strip() for l in (re.search(rf"^## {h}\s*\n(.*?)(?=^## |\Z)", text, re.M | re.S) or [0, ""])[1].splitlines() if l.strip()]
        kind = (re.search(r"\*\*Kind:\*\*\s*(.+)", text) or [0, ""])[1].lower()
        evidence = (re.search(r"\*\*Evidence:\*\*\s*(.+)", text) or [0, ""])[1]
        goals = section("What they want from the system")
        title = re.search(r"^# (.+)$", text, re.M).group(1).strip()
        found = sources_in(evidence) or [{"path": f"Actors/{path.name}", "symbol": title}]
        who = (kind[:1].upper() + kind[1:]).strip() or "Actor"
        record = {"id": path.stem, "name": title, "description": f"{who}.", "sources": found,
                  "actorKind": "external-system" if "system" in kind else ("agent" if "agent" in kind else "person"), "goals": goals or [title]}
        if evidence:
            record["details"] = f"Evidence: {evidence}"
        for field, heading in (("reach", "How they reach it"), ("notToBeConfusedWith", "Not to be confused with")):
            if section(heading):
                record[field] = section(heading)
        records.append(record)
        sources += found
        for target in re.findall(r"\]\(([^)#]*\.dev/[^)#]+\.json)", text):
            key = posixpath.normpath(posixpath.join("Actors", target))
            if key in converter.key:
                related["{}#{}".format(*converter.key[key])] = {"ref": "{}#{}".format(*converter.key[key]), "relationship": "Serves this actor."}
    if not records:
        return []
    return [{"kind": "actor", "area": ".", "title": "Actors", "description": "The people and outside systems this system is for.",
             "sources": sources, "entities": records, "relatedViews": list(related.values())}]


def rename_unknown_fields(doc, owner):
    """A field the standard does not name becomes x-<owner>-<field>."""
    for _ in range(20):
        errors = [e for e in EMBEDDED.iter_errors(doc) if e.validator in ("unevaluatedProperties", "additionalProperties")]
        if not errors:
            return
        for error in errors:
            target = doc
            for step in error.absolute_path:
                target = target[step]
            for name in re.findall(r"'([^']+)'", error.message):
                if isinstance(target, dict) and name in target and not name.startswith("x-"):
                    if not owner:
                        sys.exit(f"{doc['area']}#{doc.get('id', doc['kind'])}: '{name}' is not a field of the standard. Pass --owner <your id> to rename such fields x-<your id>-<field>.")
                    target[f"x-{owner}-{name}"] = target.pop(name)


MARKDOWN_LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")


def generate(root, name, prefix="", owner=None, description=None):
    files = {p: without_prefix(d, prefix) for p, d in read_dev_files(Path(root)).items()}
    converter = Converter(files)
    documents = [converter.mentions(converter.relink(d)) for d in converter.documents()]
    documents += [converter.mentions(converter.relink(d, "Actors")) for d in actors(root, converter)]
    for doc in documents:
        rename_unknown_fields(doc, owner)
    header = {"$schema": ENTRY["$id"], "zspace": 1, "draft": ENTRY["properties"]["draft"]["const"], "name": name}
    if description:
        header["description"] = description
    return header, documents


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    option = lambda name: sys.argv[sys.argv.index(name) + 1] if name in sys.argv else ""
    prefix, owner, description = option("--prefix"), option("--owner"), option("--description")
    for value in (prefix, owner, description):
        if value:
            args.remove(value)
    if len(args) != 3:
        sys.exit(__doc__)
    header, documents = generate(args[0], args[1], prefix, owner or None, description or None)
    output = Path(args[2])
    if "--directory" in sys.argv:
        for doc in documents:
            doc = dict(doc)
            area = doc.pop("area")
            write(output.parent / "parts" / ("" if area == "." else area) / (doc.get("id", doc["kind"]) + ".json"), doc)
        write(output, {**header, "documents": {"directory": "parts"}})
    else:
        write(output, {**header, "documents": documents})
    print(f"{len(documents)} documents -> {output}")
