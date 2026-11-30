# Companion standard: reading a zspace

**Draft 6.** Companion to the [zspace metadata standard](zspace-metadata-standard.md), version 1. It is for programs that show, search or query a zspace: viewers, crawlers, agents. It says what they MUST and SHOULD do; how a viewer draws is its own business.

## What a reader needs

To read a zspace a program needs this, and only this:

| Need | For |
| --- | --- |
| **A way to fetch a file by address**: an HTTP GET of a URL, or a file read of a path | The entry document, and every `file` entry. Nothing is needed of the host beyond that |
| **A JSON parser** (UTF-8) | Every document |
| **A way to list a directory**, where the zspace uses the directory form | The directory form only: a git tree or a file system can be listed, a plain website cannot, and a zspace on a website uses embedded documents or `file` entries instead |
| **The draft it supports**, by exact number, while version 1 is under development | Deciding to read or to stop (§1) |
| **Markdown, the safe part**: paragraphs, lists, bold, inline code, links | `details`, and an actor's `description`, `goals`, `reach` and `notToBeConfusedWith` (§4) |

It does not need the schema (only a validator does), any file of the described system, or any file outside the entry document's directory. A program that can do the five things above can read any zspace; a program that wants to show its sources as links to the system also needs to know where the system is (a repository host, a workspace).

For an address in a repository the second row is the host's way of reading a file at a branch, tag or commit; for a website it is the entry document's URL and the URLs of its `file` entries, relative to it.

## 1. Loading

1. **Find the entry document** at the address you were given. Given a website or a repository and no more, use the default location ([standard §2.1](zspace-metadata-standard.md#21-where-a-zspace-resides-and-its-default-location)); given a zspace reference such as `api#foo`, resolve it to `api/.zazzcat-com/zspaces/foo/zspace.json` (and `#zspace` to the default one at that place); given a URL or path that ends `zspace.json`, use that. Do not look anywhere else.
2. **Check the version and the draft.** If `zspace` is not a version you support, or while version 1 is under development `draft` is not a draft you support, say so and stop. Do not guess.
3. **Gather the documents.** For a list, take each embedded document, and read each `file` relative to the entry document. For a directory, list it and read each `.json` file below it; the file's place gives its `area` and `id` when it leaves them out. A directory on a host that cannot list is an error to report.
4. **Read each document on its own.** A document that cannot be read, is not JSON, or is of a kind you do not know is skipped and reported by its place and kind; the others are still shown. A reader MUST NOT stop at the first bad document.

## 2. Resolving

- **Areas** form a tree by prefix (`api/orders` inside `api` inside `.`). An area with no document is still a place in the tree.
- **A reference** resolves to a document or a record of the same zspace. A reference that does not resolve MUST NOT break the rest of the document: show the text without a link, or the id as it is, and say so if asked. An edge in a diagram whose end is missing is left out of the picture and kept in its table.
- **A link in Markdown text** whose target names a document or record of the zspace is a reference ([standard §5.4](zspace-metadata-standard.md#54-references-in-text)): link it to that document or record. A target that names nothing and is not an absolute URL is a locator: show it as text, or as a link to the system if the system is known.
- **An actor reference** (`actorRef`, or `actor` on a component or node) is a reference like any other. If it does not resolve, show the name the document gives (`actor`, `persona`).
- **A locator** (`path`, a source) is shown as text. If the viewer knows the system (a repository host, a workspace), it MAY turn a locator into a link, but never fails because it cannot.

## 3. What is not known

| You meet | Do |
| --- | --- |
| A kind you do not know | Skip the document and report it. A viewer MAY instead show its title and records generically |
| A kind or relationship value you do not know in a known kind | Draw it plainly (a generic shape, a plain line) and say it is unknown. Never read it as a value you do know |
| A field you do not know | Ignore it. `x-<id>-<name>` fields are their owner's; a viewer MAY show them as labelled values |
| Another `zspace` version or `draft` | Report and stop (§1) |

A reader decides whether it knows a kind by exact match against its own list of kinds.

## 4. Meaning to act on

- A **decision** with `status` `open` and a **blocker** that is not `resolved` are waiting. A viewer SHOULD gather them in one list across the zspace, with `waitingOn`, `blocks`, `canUnblock` and `unblockWhen`.
- An `area` record's `purpose` is the description of its area.
- `details` is Markdown. A viewer renders only the safe part (paragraphs, lists, bold, inline code, links) and shows any HTML as text. A link in `details` that is not an absolute URL is a locator.
- `evidenceStatus` SHOULD be visible wherever a record is shown, so a proposal is not mistaken for a fact.
- A drawn view is a diagram only in the viewer; its tables MUST show everything the data says, for when drawing fails.

## 5. Large and changing zspaces

A reader SHOULD read documents on demand when it can (the area being looked at first), and SHOULD revalidate by the host's own means (ETag, git history) and not read what has not changed. Documents in the directory form change one file at a time, so a reader that watches a directory need reread only the files that changed.
