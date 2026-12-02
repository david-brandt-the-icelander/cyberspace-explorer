# Companion standard: bundles of zspaces

A **bundle** is a collection of zspaces served from one place, with a manifest, `bundle.json`, that names them and says which one is the **hub**. A viewer given the address of a bundle opens the hub at once, and lets the reader move to any other zspace in it from a menu. This companion says what the manifest holds, how a bundle is made and checked, and what a viewer does with one. It is not part of the zspace standard: a zspace is the same with or without a bundle around it ([§2.2](zspace-metadata-standard.md) names several zspaces at one place; a bundle gathers zspaces that need not share a place, or an owner).

The words MUST, SHOULD and MAY are used as in RFC 2119. The JSON Schema is [`bundle.schema.json`](bundle.schema.json). It checks the shape; the rules in §2 and §3 are checked by the validator ([`cyberspace-generator validate bundle.json`](../../README.md)).

## 1. The idea: a bundle holds the zspaces, not their sources

A bundle carries the zspace documents themselves. What the zspaces describe (repositories, sites) is **not** read: a zspace's `source` is only where links to its files go.

- **Reading a bundle needs nothing but the bundle.** Whoever can fetch `bundle.json` and the files it lists can navigate every zspace in it. There is no sign-in, no token and no request to the host of any source.
- **Seeing the sources is a separate matter.** A link from a zspace to a file opens it on its own host, where the host decides whether the reader may see it. Nothing in a bundle grants access to a source, or lets a reader call anything on the system it describes.
- **What needs source text is carried as data.** The XML doc comments a view shows under a source reference (`path` and `symbol`) are extracted when the bundle is made and kept in a file of their own, so a viewer shows them without reading any source.

## 2. The manifest

```json
{
  "bundle": 1,
  "name": "Crumb systems",
  "builtAt": "2026-12-01",
  "default": "hub",
  "zspaces": [
    { "id": "hub", "name": "Crumb", "description": "…", "source": "https://github.com/example/crumb",
      "entry": "hub/zspace.json", "paths": ["hub/zspace.json"], "docComments": "hub/doc-comments.json" },
    { "id": "api", "name": "Crumb API", "source": "https://github.com/example/crumb-api/tree/main/api",
      "entry": "api/zspace.json", "paths": ["api/zspace.json", "api/parts/vision.json", "…"] }
  ]
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `bundle` | yes | The version of this format: `1`. A viewer reports a bundle of another version instead of guessing |
| `name`, `description` | no | What the bundle is |
| `builtAt` | no | When it was made: a date, or a UTC time |
| `default` | no | The `id` of the hub, opened when none is asked for. The first zspace when absent |
| `zspaces` | yes | At least one zspace (§2.1) |

### 2.1 A zspace of the bundle

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Names the zspace in addresses: letters, digits, `.`, `_` and `-`, starting with a letter or digit, at most 64. Unique in the bundle |
| `name`, `description` | no | Shown in the viewer's menu. The `id` is the name when there is none |
| `source` | no | The repository or site the zspace describes, as a viewer takes an address (a repository, a branch or tag and a folder: `…/tree/<ref>/<folder>`). Used to make links to its files, with `HEAD` as the ref when the address names none; a viewer makes no link from a value that is not an `http` or `https` address, nor from a site, which has no files to point to |
| `entry` | yes | The zspace's entry document. One of `paths` |
| `paths` | yes | Every file a viewer may read for this zspace: the entry document and each document it holds, in any form ([§2.1 of the standard](zspace-metadata-standard.md)). A static host cannot list a directory, so the list is given; a zspace in the directory form is every `.json` file of `paths` below the directory its entry names |
| `docComments` | no | A file `{ "<path>": { "<symbol>": "<comment lines>" } }`: for each `path` and `symbol` a document cites in a source file that can carry doc comments, the lines of the comment with its markers taken off: `///` or `'''` for the XML doc comments of the C family, F# and Visual Basic; `/** … */` above a declaration for JavaScript and TypeScript (`.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx`); `///` above it for Rust (`.rs`); the docstring below a `def` or `class` for Python (`.py`). How a viewer reads the lines follows the file's extension: XML tags for the first, `@param`, `@returns` and `@throws` for JSDoc, `:param:`, `:returns:` and `:raises:` for Python, the sections `# Arguments`, `# Returns`, `# Errors` and `# Panics` for Rust, and in all but the first the first paragraph is the summary. A viewer reads it when first needed |

### 2.2 Paths

Every path in the manifest (`entry`, each of `paths`, `docComments`) is **relative to the manifest**, written with `/`, and stays below it: no leading `/`, no `\`, no `:` (so no URL), no empty, `.` or `..` segment. A viewer MUST refuse a manifest with a path that breaks this, and MUST NOT read a file the manifest does not list (other than `docComments`). A viewer resolves a path against the address of the manifest, so the files of a bundle share its origin and folder.

## 3. Checking a bundle

The validator checks, beyond the schema: that `default` is an `id`; that ids are unique; that each `entry` is among its `paths`; that no path is listed twice, breaks §2.2 or names a file that is not there; that `docComments`, when given, is a file; and, for each zspace, everything [the validation companion](companion-validation.md) asks of one, reported under its `id`.

## 4. Making a bundle

`cyberspace-generator bundle` collects zspaces from disk:

```bash
cyberspace-generator bundle hub=../crumb api=../crumb-api --name "Crumb systems" --default hub \
  --source hub=https://github.com/example/crumb --source api=https://github.com/example/crumb-api/tree/main/api --out dist
```

Each `ID=TARGET` is a repository root or an entry document. For each, the generator copies the entry document (as `<id>/zspace.json`) and every document file under `<id>/`, finds the doc comments of the symbols the documents cite (in the repository the zspace is in), and writes `bundle.json` last, then checks it. `SOURCE_DATE_EPOCH` fixes `builtAt` for a build that must repeat. Anything that writes the manifest and files of §2 makes a bundle; the generator is one way.

## 5. Showing a bundle

The zspace app (zazzcat.com/apps/zspace) opens a bundle with `?bundle=<address of bundle.json>`, which opens the hub, and `&space=<id>` to start at another zspace; an `id` the bundle does not have is an error that names those it has. The address after `#` is the place inside the zspace, as ever. `?url=` (one repository) and `?bundle=` together are an error. A viewer SHOULD:

- read a bundle over `https`, or `http` from the same machine, and say so when it cannot read one; a bundle's host has to allow the read from the viewer's origin (CORS), which a browser reports no more closely than "blocked", so the message names it as the likely cause;
- offer the zspaces of the bundle as a menu in which the current one is marked and the hub named, and the way to a repository of the reader's own;
- make a link to a source file only as §2.1 allows, and show the path as it is, not as a link, when it cannot;
- keep the bundle and zspace in what it remembers of a place (history, bookmarks) so that the place can be opened again.

A bundle's content is the work of whoever made it and MUST be treated as untrusted: shown as text, linked only to `http` and `https` addresses, read only from the paths the manifest lists.
