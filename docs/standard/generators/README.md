# Reference generators

The standard includes these for convenience. A generator reads some other source and writes a zspace; it is not part of what a zspace is, and a zspace made any other way is as good. Each result should pass [the reference validator](../tools/check.py).

| Generator | Reads | Status |
| --- | --- | --- |
| [`dev.py`](dev.py) | A repository's `.dev` folders and its `Actors/` folder | Provided |
| C# attributes | Attributes on classes and members, with the namespace as the area | Planned |

## `dev.py`

```bash
python3 docs/standard/generators/dev.py . "My system" .zazzcat-com/zspace.json --owner my-id
python3 docs/standard/generators/dev.py . "My system" .zazzcat-com/zspace.json --owner my-id --directory
```

- The first writes one entry document with every document embedded; `--directory` writes the entry document and one file per document under `parts/` ([directory form](../zspace-metadata-standard.md#43-the-directory-form)).
- `--prefix <folder>/` is for `.dev` files that cite paths from a larger repository's root, such as a subtree of it.
- A field the standard does not name is renamed `x-<id>-<field>`, with `--owner <id>` giving your id (yours and yours alone). Without `--owner` such a field is an error, not silently renamed.
- It needs the Python `jsonschema` package.

### What it makes of the `.dev` files

| In the `.dev` files | In the zspace |
| --- | --- |
| `<folder>/.dev/<kind>.json` | A document, with `area` = the folder (root `.`) and `id` = the kind, or the machine of a state diagram |
| `$schema`, `folder` and `schemaVersion` in each file | Not written: `area` says the folder, and the version is the entry document's |
| A `folder` file | The `area` kind |
| A quality requirement's `area` field | `quality` |
| `Actors/<name>.md` | The `actor` view of the root, with the evidence line as sources and the links to `.dev` files as `relatedViews`; references to an actor become `actorRef` (`.#actor/<name>`) |
| `{ "path": "x/.dev/decisions.json", "entityId": "y" }` | `{ "ref": "x#decisions/y" }`; a path to anything else stays a locator (`path`) |
| `relatedViews: [{ kind, folder, path, relationship }]` | `relatedViews: [{ ref, relationship }]` |
| A component's `folder` and `diagram` path | `area` and `diagram: "<area>#component"` |
