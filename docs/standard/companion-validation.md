# Companion standard: validating a zspace

**Draft 7.** Companion to the [zspace metadata standard](zspace-metadata-standard.md), version 1. That standard says what is correct; this one says how to find out, and how to show that a validator does.

## 1. Three kinds of check

A zspace is **valid** when it passes the first two. The third is optional and never part of validity.

| Check | Question | How |
| --- | --- | --- |
| **Shape** | Is every document of the right form? | Validate the entry document against [`zspace.schema.json`](zspace.schema.json) (JSON Schema 2020-12). A document kept in a file is validated against [`document.schema.json`](document.schema.json) |
| **Integrity** | Do the pieces fit together? | The rules in §2, which a schema cannot state |
| **Evidence** | Is it true of the system? | *Optional.* Look at the system: do the cited locators exist, do the symbols? Report as warnings. A zspace may be far from its system, so a missing locator never makes it invalid |

## 2. Integrity rules

A validator reports every rule that fails, each with where (the document and the JSON pointer) and what.

1. **Documents are unique.** No two documents share an area and an id (the id defaults to the kind).
2. **Ids are unique** where the standard says so: among the records of a document, among a diagram's components, types, states, nodes and artifacts, and among the steps of a flow and the stages of a journey.
3. **Files exist.** Every `file` entry names a file that exists and holds one document; a `directory` exists.
4. **Directories agree.** In the directory form a file's `area` and `id`, when present, equal those its path says.
5. **References resolve.** Every `ref`, `diagram`, `actorRef` and `relatedViews[].ref`, and every `actor` on a component or node, names a document or record of this zspace; a record reference names a record that is there. An actor is a record like any other, and an actor that nothing names is allowed.
6. **Edges resolve inside a document.** Every `from` and `to` is an id of the same document; `initialState` is a state; `deployedTo` is a node; `atStep` is a step of the same use case.
7. **A step's actor matches its kind.** A step with `participantKind` `actor` has an `actorRef`; a step by the `system` has none (the schema also says this).
8. **Components name their area.** A component that is not `external` has an `area`; a component with a `diagram` has the area that diagram is of.
9. **Every item has an anchor** ([standard §8.5](zspace-metadata-standard.md#85-work)). Every `backlog` record has a relationship with `relation` `affects` whose `ref` names a record that is there, in a document of kind `capability`, `feature`, `user-journey`, `use-case`, `operation`, `component`, `requirements` or `quality-requirements`.
10. **A task is part of work.** A task's `partOf.ref` names a record that is there in a `backlog` or a `tasks` document.
11. **Teams are teams.** An assignee of kind `team`, and a team's `parent`, name a record that is there in a `teams` document.

## 3. Output

A validator SHOULD print one problem per line as `<where>: <what>` and exit non-zero if any problem is an error. It SHOULD offer the same as JSON. It SHOULD report every problem it finds, not stop at the first.

[`tools/check.py`](tools/check.py) is the reference validator for shape and integrity (it needs the Python `jsonschema` package), and `cyberspace-generator validate` is a second implementation in Rust, with the schemas built in:

```bash
python3 docs/standard/tools/check.py docs/standard/examples/single/zspace.json
python3 docs/standard/tools/check.py docs/standard/examples/directory/zspace.json
```

## 4. Conformance cases

An implementation conforms when it gives the expected verdict on every case. A case is a small change to a **golden zspace** that is valid: [`examples/single`](examples/single/zspace.json) and [`examples/directory`](examples/directory/zspace.json) here, and the converted Crumb example (27 documents) as a larger one. Cases are described as patches over the golden file, so they stay small.

**Valid**

| Case | Shows |
| --- | --- |
| The single and directory examples | They hold the same zspace; both are valid |
| A website's entry document with `documents: []` and `related` | An empty zspace is valid |
| One document of each of the 10 view kinds and each of the 26 knowledge kinds | Every kind is accepted |
| Two backlog items, anchored to a use case and to a component; a task assigned to a team, a subtask assigned to an agent and one to a person, with `claimedUntil`, `rank` and `comments`; a team with a `parent` | The work kinds are accepted |
| A backlog item anchored to a requirement | Allowed |
| An `x-34141341-foobar` field on an entry, a document, a record, a source | Extensions are allowed |
| A document of kind `x-34141341-sketch` with a `title` | An extension kind is allowed |
| A relationship with `path` and no `ref` | A locator is allowed |
| `related` entries by `location` and by zspace reference (`#foo`, `api#foo`) | Both forms are allowed |
| `evidenceStatus` on a view and on a behaviour record | Allowed |
| `details` on a record of each behaviour view, with a link to a document and to a record | Allowed; the link is not checked, since a target that names nothing is a locator |
| A source whose path names nothing that exists | Locators need not resolve |

**Invalid: shape**

| Case | Expect |
| --- | --- |
| `zspace` is `2` or missing; `draft` missing or not the current draft (`5`, `6`); `name` or `documents` missing | error |
| A document of kind `sketch`, `actors` or `folder` | error (unknown kind) |
| A field `x-foobar` (no id of its own), or a kind `x-sketch` | error |
| A field the standard does not name, on an entry, a document or a record | error |
| One required field removed, once for each view kind | error |
| A value outside an enum (a relationship `kind`, a node `kind`, `actorKind`) | error |
| An area of `..`, `a/../b` or `a#b`; an id containing `/` | error |
| A `file` of `../x.json` or `/x.json` | error |
| A `related` entry with neither `location` nor `zspace`; a malformed zspace reference | error |
| `documents` as a list *and* a directory | error |
| A state diagram with no `id` | error |
| A backlog `type` of `bug`, or none; a `rank` that is not a number | error |
| A comment with no `by`, a `by` that is not a user id (`Ann Baker`), or an `at` that is not UTC (`2026-12-02 10:00`) | error |
| A task `state` of `done`; a task with no `partOf`, or a `partOf` with a `path` | error |
| An assignee `{ "kind": "person", "name": … }`, a user id with a space, or a team with an `id`; a `claimedUntil` that is not UTC | error |
| A team with no `members`; an `owns` of `../x` | error |

**Invalid: integrity**

| Case | Rule |
| --- | --- |
| Two documents with the same area and id | 1 |
| Two components with one id; two steps with one id | 2 |
| A `file` that does not exist; a file that holds a list | 3 |
| In the directory form: `area` in the file differs from its path | 4 |
| A `ref` to a missing document; to a missing record | 5 |
| An `actorRef`, or an `actor` on a component, that names no record | 5 |
| A relationship, transition, `initialState`, `deployedTo` or `atStep` that names nothing | 6 |
| A step by an `actor` with no `actorRef`; by the `system` with one | 7 |
| A component with no `area` that is not `external` | 8 |
| A backlog item with no relationships; whose `affects` names a decision, a document rather than a record, or a locator; or whose only reference to a use case is `relates-to` | 9 |
| A task `partOf` a decision, a document, or a record that is not there | 10 |
| An assignee of kind `team`, or a team's `parent`, that names an actor | 11 |

**Evidence (warnings only)**: a source whose file is missing from the system gives a warning and a valid verdict.

**Source rule** (checked by looking at the source, not the zspace): a source that has a `zspaces/zspace/` folder under `.zazzcat-com/` is wrong; that name is the default zspace's.

## 5. Tests

The cases above are tests: [`crates/zspace/tests/conformance.rs`](../../crates/zspace/tests/conformance.rs) runs them against the Rust checker, each as a small change to the examples, and, where `jsonschema` is installed, requires the reference checker to reach the same verdict. A new implementation is shown to conform by passing the same cases.
