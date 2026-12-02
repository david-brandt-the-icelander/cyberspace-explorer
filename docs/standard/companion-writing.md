# Companion standard: writing a zspace

**Draft 7.** Companion to the [zspace metadata standard](zspace-metadata-standard.md), version 1. It is for programs and agents that produce a zspace, whether from `.dev` files in other folders, attributes on C# classes, a sitemap, or by reading code. The standard says what a result must look like; this says how to make a good one.

## 1. Put it where it is found

- A repository: `.zazzcat-com/zspace.json` at its root, or at the folder it describes.
- A website: `/.well-known/zazzcat-com/zspace.json`.
- A second zspace at the same place: `.zazzcat-com/zspaces/<name>/zspace.json`, and a `related` entry `{ "zspace": "#<name>" }` so that readers can find it. Never name one `zspace`.
- Put nothing else under `.zazzcat-com/`: zazzcat.com owns the names there.
- Your own fields are `x-<id>-<name>`, where `<id>` is yours and yours alone ([standard §9](zspace-metadata-standard.md#9-extensions)). Choose it once and keep it.

## 2. Choose a form

| The system | Write |
| --- | --- |
| Small, or rewritten whole each time | Embedded documents in one file |
| Changes quickly, in a repository | The directory form, one file per document, so a commit touches only the documents that changed |
| A website | Embedded documents, or `file` entries (a site cannot be listed) |

## 3. Generate deterministically

- The same system gives the same bytes. Write documents in a fixed order and keys in a fixed order, so a diff shows only what changed.
- Keep ids stable. An id is kept when what it names moves; a new id for the same thing breaks every reference to it. Derive ids from something that does not change (a qualified type name, a route), not from position.
- Never write a document that has not changed. In the directory form compare before writing.
- Write the whole zspace, or leave documents alone: do not delete a document you did not generate.

## 4. Say only what you know

- Give each record an `evidenceStatus`. `source-verified` only for what you checked against the system, and then with `sources`. What you merely read in prose is `documented`. What is intended is `proposed`. A record that mixes them takes the weakest.
- Do not invent. No transitions to complete a lifecycle, no actors every system is assumed to have, no components for namespaces that do nothing. If the source does not say, leave it out: an absent document is not an empty one.
- One owner per fact. Write a fact once, in the most specific area it belongs to, and reference it from elsewhere. A parent area never copies its children.
- Anchor work. A backlog item `affects` the most specific view record or requirement it changes; if none exists yet, write the requirement first ([standard §8.5](zspace-metadata-standard.md#85-work)).
- Describe, do not report. Test results, build outcomes and what is deployed now are readings; they belong to the tools that produce them.

## 5. Keep it safe

- No secrets. Configuration records name a setting and say whether it is `sensitive`; they never give its value.
- No personal details. Actors and contacts are roles and channels; who has a task or is in a team is a user id ([standard §8.5](zspace-metadata-standard.md#85-work)).
- Only the entry document's directory. Never reference or require a file outside it.

## 6. Take it from other sources

| Source | Suggested mapping |
| --- | --- |
| `.dev` files | The reference generator [`generators/dev.py`](generators/README.md): the folder becomes the `area`, the file name the `id`, actor files become the `actor` view |
| C# attributes | (A reference generator is planned.) An attribute names a kind and an id; the namespace or project is the area; the type's qualified name is the `symbol` of a source and the basis of a stable id |
| Code read by an agent | One document per kind, per area, with `sources` for every claim, and `evidenceStatus` `source-verified` only after a second read |

## 7. Links in text

In Markdown (`details`, and an actor's `description`, `goals`, `reach` and `notToBeConfusedWith`) link to another document or record with its reference, `[the parts](.#component)` or `[placing an order](api#use-case/place-order)` ([standard §5.4](zspace-metadata-standard.md#54-references-in-text)). Link to the system's own files with a locator, and to anything else with a URL. Do not write a reference that names nothing: it will be read as a locator.

## 8. Check before you publish

Run a validator ([Validation](companion-validation.md)). A zspace that is valid is well-formed, not true: truth is checked by reading what it cites.
