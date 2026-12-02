# The zspace metadata standard

**Version 1, under development (draft 7).** Published at <https://zazzcat.com/pearls/zspace-metadata-standard.md>. This standard says what a zspace is and exactly what its files contain. It does not describe any program. It is the layout we recommend.

A **zspace** is a description of a system: its parts, how they connect, what it does for whom, and what is known about it (decisions, risks, requirements, runbooks and so on). It is written as JSON, usually by tools and agents, and read by viewers such as the **zspace app** (<https://zazzcat.com/apps/zspace>, once called the zspace-explorer). *Cyberspace* is a particular way the zspace app can render a zspace, in 3D; it is a rendering, not part of this standard.

Some things are deliberately not here, because they have standards of their own:

| Companion standard | About |
| --- | --- |
| [Validation](companion-validation.md) | Deciding whether a zspace is correct, with the conformance cases |
| [Reading](companion-reading.md) | What a program that shows or queries a zspace must do |
| [Writing](companion-writing.md) | What a program that produces a zspace should do |
| [Bundle](companion-bundle.md) | A collection of zspaces served from one place, opened at a hub (`bundle.json`) |

The words MUST, SHOULD and MAY are used as in RFC 2119. The JSON Schema in this folder is part of the standard: [`zspace.schema.json`](zspace.schema.json) for the entry document and everything in it, and [`document.schema.json`](document.schema.json) for a document kept in a file of its own. Where this text and the schema disagree, the schema is right and this text has a defect.

---

## 1. A zspace in one minute

```json
{
  "$schema": "https://zazzcat.com/pearls/zspace/1/draft/7/zspace.schema.json",
  "zspace": 1,
  "draft": 7,
  "name": "Crumb",
  "documents": [
    { "kind": "vision",    "area": ".",   "title": "Why Crumb exists", "entities": [ … ] },
    { "kind": "actor",     "area": ".",   "title": "Who uses Crumb",   … },
    { "kind": "component", "area": ".",   "title": "Crumb: its parts", … },
    { "kind": "use-case",  "area": "api", "title": "Placing an order", … },
    { "kind": "decisions", "area": "api", "title": "Decisions about the API", … }
  ]
}
```

The whole example is [`examples/single/zspace.json`](examples/single/zspace.json); the same zspace as a directory of files is [`examples/directory/`](examples/directory).

Four ideas carry everything else:

- **One entry document**, always called `zspace.json`, found at a default place in a website or a repository (§2).
- **Documents** hold the content. Each is about one **area** of the system and has one **kind**: a view (a diagram, or a written description of behaviour) or a set of records of knowledge (§4, §6, §7, §8).
- **References** connect documents with short strings such as `api#component` (§5).
- **Nothing lives outside.** Everything needed to show the system is in the entry document, or in files below it (§2.4).

---

## 2. Finding a zspace

### 2.1 Where a zspace resides, and its default location

A zspace **resides at a place** in a source: the source's root or, in a repository, a folder below it. (A website has only its root.) At a place, the **default zspace** and any **named** ones are found like this:

| The source is | The default zspace is | The zspace named `foo` is |
| --- | --- | --- |
| A website, `https://example.com` | `https://example.com/.well-known/zazzcat-com/zspace.json` | `…/.well-known/zazzcat-com/zspaces/foo/zspace.json` |
| A git repository, at a place `<place>` (`.` is the root) | `<place>/.zazzcat-com/zspace.json` | `<place>/.zazzcat-com/zspaces/foo/zspace.json` |

A repository is read at the branch, tag or commit being asked for. zazzcat.com owns the names under `.zazzcat-com/` and `/.well-known/zazzcat-com/`: a source puts there only what this standard defines. A program given a source and nothing more looks only at the default zspace of its root.

### 2.2 More than one zspace

A source may hold several: a repository with one per service, a site with one per brand.

- A zspace has a **name**: any text without `/` or `#`. The default zspace is named **`zspace`**, and that name is reserved: there MUST NOT be a `zspaces/zspace/` folder.
- A **zspace reference** is `<place>#<name>`. `#foo` is the zspace `foo` residing at the same place as the zspace that mentions it; `api#foo` is `foo` at the place `api`; `.#foo` is `foo` at the root. `#zspace` is the default zspace of that place. zspaces point at each other with them, in `related` (§3).
- Any zspace, in this source or another, may instead be addressed directly by the URL or path of its entry document, whose file name is always `zspace.json`.

### 2.3 Making it by machine

A zspace may be written by hand, or generated from anything: `.dev` files in other folders, attributes on C# classes, a site's sitemap. The standard says what the result looks like, and for convenience **includes reference generators**, in [`generators/`](generators/README.md): one that reads `.dev` files is provided, and one that reads attributes on C# classes is planned. A generator is not part of what a zspace is; a zspace made any other way is as good. Where a source changes quickly, use the *directory form* (§4.3): one file per document, so a change rewrites one small file and not the whole zspace.

### 2.4 Nothing outside

A zspace is complete in itself.

- Everything a program needs in order to show it is in the entry document or in files below the entry document's directory. A `file` or `directory` path never leaves that directory (no `..`, no leading `/`).
- A **locator** (`path` in a source, a link or a relationship) points *at the described system*, for people and tools that have the system in front of them. It is never part of the zspace and never has to resolve.

---

## 3. The entry document

| Field | Required | Meaning |
| --- | --- | --- |
| `$schema` | no | `https://zazzcat.com/pearls/zspace/1/draft/7/zspace.schema.json` |
| `zspace` | **yes** | The format version: `1` |
| `draft` | **yes**, while version 1 is under development | The draft this document follows: `7` (§11) |
| `name` | **yes** | What to call the system, at most 200 characters |
| `description` | no | One sentence |
| `documents` | **yes** | The content: a list of documents, or a directory of them (§4) |
| `related` | no | Other zspaces that belong with this one: `{ "zspace": "#foo" }` (§2.2) or `{ "location": URL }`, and a `relation`; at most 50. `relation` is one of `subsidiary`, `parent`, `sibling`, `partner`, `same-owner`, `service`, `source` (a repository that describes this site), `other`. They are suggestions, not part of this zspace |
| `noAi` | no | For a website: path prefixes (each beginning `/`) that a program must not send to an AI model, at most 200 |

Any field of the form `x-<id>-<name>` is allowed (§9). No other field is.

---

## 4. Documents

### 4.1 What a document is

A document holds one view or one set of records about **one area**. Every document has:

| Field | Required | Meaning |
| --- | --- | --- |
| `kind` | **yes** | What the document is (§6) |
| `area` | **yes**; in the directory form (§4.3) the path says it and the field may be left out | The part of the system it is about (§5.1) |
| `id` | no; **yes** for a state diagram | Its name within the area. Defaults to the kind |
| `title` | **yes** | What the document is |
| `description` | views: **yes**; knowledge: no | One sentence |
| *the kind's own fields* | | §7, §8 |

A document is identified by its **area and id**. Two documents in one zspace never share both. Most kinds appear once per area, so the id is the kind; a state diagram describes one state machine, an area may have several, and each takes the machine's name as its `id` (`Order`, `Session`).

### 4.2 Three ways to hold documents

`documents` is one of:

| Form | Looks like | Use it when |
| --- | --- | --- |
| **Embedded** | An item that is the document itself | The zspace is small or rewritten whole |
| **In a file** | `{ "file": "parts/api/use-case.json" }`, a path relative to the entry document | You want some documents in files of their own, and to say exactly which |
| **A directory** | `{ "directory": "parts" }` | The system changes quickly (§4.3) |

A list may mix embedded documents and files. A directory stands alone. The zspace means the same however its documents are held: moving a document from one form to another changes nothing a reader can see.

### 4.3 The directory form

For a system that changes all the time, the whole zspace should not be rewritten at every change. In the directory form the entry document stays small and stable, and each document is a file:

```
.zazzcat-com/
├── zspace.json                 { …, "documents": { "directory": "parts" } }
└── parts/
    ├── vision.json                 area ".",    id "vision"
    ├── actor.json                  area ".",    id "actor"
    ├── component.json              area ".",    id "component"
    └── api/
        ├── component.json          area "api",  id "component"
        ├── use-case.json           area "api",  id "use-case"
        └── Order.json              area "api",  id "Order"     (a state diagram)
```

- Every `.json` file below the directory is one document. Other files are ignored.
- A file is at **`<area>/<id>.json`**; the root area `.` has its files directly in the directory.
- `area` and `id` may be left out of the file, since the path says them. If present they must agree with the path.
- The directory form needs a host that can list a directory: a git repository or a file system. A website cannot be listed, so it uses embedded documents or `file` entries.

---

## 5. Areas, ids and references

### 5.1 Areas

An **area** is a named part of the described system. For a repository an area is usually a folder; for a C# system a namespace or project; for a website a section. The standard does not say which. It says only how areas are written:

- `.` is the root, the whole system.
- Anything else is segments separated by `/`: `api`, `api/orders`, `shop/checkout`. A segment is never `.` or `..` and never contains `#`.
- Areas nest by prefix: `api/orders` is inside `api`, which is inside `.`. An area needs no document of its own to exist; it exists if any document names it or a deeper area.

### 5.2 Ids

An id is any non-empty text without `/` or `#`. Ids are unique where the standard says so: among the components of a diagram, the records of a document, the documents of an area. **An id is kept when what it names moves**, and every reference to it moves with it.

### 5.3 References

| Form | Looks like | Names |
| --- | --- | --- |
| Document | `api#component` | the document with id `component` in area `api` |
| Record | `api#decisions/one-file` | the record, component, type, state or node `one-file` in that document. An actor is a record like any other: `.#actor/customer` |
| Area | `api/orders` | an area; written alone, in `area` fields |
| zspace | `api#foo` | a zspace (§2.2); only in `related` |

The root area is `.`: `.#vision`, `.#actor/customer`. A reference to a document or a record MUST name something in the same zspace. To point at something outside it, use a locator (§2.4).

### 5.4 References in text

Some text is Markdown: every `details`, and the `description`, `goals`, `reach` and `notToBeConfusedWith` of an actor. A Markdown link in such text whose target names a document or a record of this zspace (`[its decisions](worker#decisions)`, `[placing an order](api#use-case/place-order)`) is a **reference**: it links to that document or record. Any other target that is not an absolute URL is a locator (§2.4). Which of the two a target is, is decided by whether it names something in the zspace, so no marker is needed, and a link that names nothing is a locator, not an error.

---

## 6. Choosing a kind

A zspace has two families of documents.

- **Views** describe the system itself: how it is built and what it does. Each is derived from the system, and says where (its `sources`, §10). There are ten.
- **Knowledge** records what surrounds the system: why it exists, what is wanted, what was decided, how it is run. There are twenty-six kinds.

Nothing is more important than the others. An actor, a use case, a journey and a decision are all documents of an area. Start from what you want to say:

| I want to say… | Write | Family |
| --- | --- | --- |
| What an area is made of, and what depends on what | `component` | view, drawn |
| What types an area declares, and how they relate | `class` | view, drawn |
| How one thing moves through states over its life | `state` | view, drawn |
| Where something runs, and what it talks to | `deployment` | view, drawn |
| How an actor reaches a goal, step by step | `use-case` | view, drawn |
| What a person goes through over time | `user-journey` | view, drawn |
| What an area can do for someone, and who may ask | `capability` | view, written |
| A behaviour it offers, with its outcome and limits | `feature` | view, written |
| The calls it exposes | `operation` | view, written |
| Who is outside it, and what they want from it | `actor` | view, written |
| Why it exists, for whom, and what success is | `vision` | knowledge |
| Who cares about it, and what they want | `stakeholders` | knowledge |
| What could go wrong | `risks` | knowledge |
| The milestones, in order | `roadmap` | knowledge |
| What it must do for its users | `requirements` | knowledge |
| How well it must run | `quality-requirements` | knowledge |
| What words mean here | `glossary` | knowledge |
| Work somebody wants done | `backlog` | knowledge |
| A chosen way to deliver some of it | `plan` | knowledge |
| How much something will take | `estimation` | knowledge |
| Work in progress | `tasks` | knowledge |
| A choice taken, or waiting on someone | `decisions` | knowledge |
| Work that is stopped, and by what | `blockers` | knowledge |
| Who takes the work, and what they own | `teams` | knowledge |
| What an area is for, and where its edges are | `area` | knowledge |
| A promise made to something outside | `contracts` | knowledge |
| How a behaviour is checked | `verification` | knowledge |
| What the build pipeline does | `pipeline` | knowledge |
| Where it runs and how a version gets there | `delivery` | knowledge |
| What was released, and what changed | `versions` | knowledge |
| A setting the code reads | `configuration` | knowledge |
| A signal it emits | `observability` | knowledge |
| A procedure to follow | `runbooks` | knowledge |
| What it deliberately does not do | `limitations` | knowledge |
| Who to reach about what | `contacts` | knowledge |
| An outside document it relies on | `references` | knowledge |

§7 and §8 say, for each kind, what it is, when to use it and what to use instead.

---

## 7. Views

A **view** describes how an area is built or what it does. Each requires `title`, `description` and `sources` (at least one; §10), and may have an `evidenceStatus` (§8.1), on the document and on the records of the behaviour views. Every record of a behaviour view may also have `details`, the full explanation as Markdown (§5.4). Fields marked ✱ are required.

"Drawn" means a viewer is expected to draw the view as a diagram. The standard fixes the data, not the picture; the reference implementation, the zspace app, shows how each kind is drawn, and is the place to look for examples.

### 7.1 Component diagram: `component`

**What it is.** The parts an area is made of (modules, services, libraries, adapters) and which part depends on which. It is the map of the area: the other views hang from it.

**Use it when.** An area has several parts that cooperate and a newcomer needs to know what they are. Write it bottom up: an area's component diagram lists its direct children, each linking to its own diagram, so the tree of areas is the tree of components.

**Not for.** Where things run (use `deployment`). The types in the code (use `class`). The order things happen in (use `use-case`). Do not make a component of every namespace, DTO or asset folder: a component is a cohesive capability, adapter, boundary or subsystem.

| Field | | Meaning |
| --- | --- | --- |
| `components` | ✱ ≥ 1 | The parts |
| `relationships` | ✱ | Lines between parts |

A component: `id` ✱, `name` ✱, `responsibility` ✱, `area` (the area this part is; ✱ unless `external`), `diagram` (the part's own component diagram, e.g. `api#component`), `external` (true for something outside the system), `actor` (a reference to an actor, for an external part that is one).

A relationship: `from` ✱, `to` ✱ (component ids), `kind` ✱, `description` ✱. Kinds: **`contains`** (`from` contains `to`; drawn as nesting) and **`depends-on`** (`from` depends on or calls `to`).

### 7.2 Class diagram: `class`

**What it is.** The types an area declares (classes, records, structs, interfaces, enums, type aliases) with their members, and how they inherit from, implement or depend on each other.

**Use it when.** An area declares several types that relate to each other and the relations are worth seeing: a domain model, a type hierarchy, a plug-in interface and its implementations.

**Not for.** The architecture (use `component`). Behaviour over time (use `state` or `use-case`). Method bodies, and the private details of every type: list the members that matter.

`types` ✱ ≥ 1: `id` ✱, `name` ✱, `kind` ✱ (`class`, `record`, `struct`, `interface`, `enum`, `type`), `sources` ✱ (locators of the files that declare it, as plain strings), `members` ✱ (text lines), `external` (declared elsewhere). `relationships` ✱: `from`, `to`, `kind` ✱ (`inherits`, `implements`, `depends-on`), `description` ✱. `from` inherits, implements or depends on `to`.

### 7.3 State diagram: `state`

**What it is.** One state machine: the states a thing can be in, where it starts, and the transitions between states, each with what triggers it, what must hold (its guard) and what it does.

**Use it when.** The code really implements a lifecycle: an order that is placed, paid, ready, collected; a connection that is open, closing, closed. One document per machine, named after it.

**Not for.** An enum called `State`, CRUD operations, a polling loop or a workflow is not by itself a state machine. Do not invent a transition to complete a lifecycle the code does not have.

`id` ✱ and `machine` ✱ (the name of the machine), `initialState` ✱, `states` ✱ ≥ 1 (`id` ✱, `description` ✱, `terminal`), `transitions` ✱ ≥ 1 (`from` ✱, `to` ✱, `trigger` ✱, `guard`, `action`). `initialState`, `from` and `to` are state ids. A transition may leave and enter the same state.

### 7.4 Deployment diagram: `deployment`

**What it is.** Where something runs and what it talks to: the processes, hosts, databases, caches, outside services and clients, the artifacts deployed to them, and the connections between them.

**Use it when.** An area contains something that is deployed on its own: a service, a container, a package, a scheduled job.

**Not for.** The logical parts of the code (use `component`: one component may run in several places, and one process may host several components). How a version gets there and how it is rolled back (use `delivery`). Do not invent servers, ports or regions the sources do not show, and never put credentials in.

`nodes` ✱ ≥ 1: `id` ✱, `name` ✱, `kind` ✱ (`process`, `host`, `database`, `cache`, `external-service`, `client`), `description` ✱, `condition` (when the node exists, if optional), `actor` (a reference to an actor, for a `client` or `external-service` that is one). `artifacts` ✱ ≥ 1: `id` ✱, `name` ✱, `source` ✱ (a locator of what it is built from), `deployedTo` ✱ (a node id), `description` ✱. `relationships` ✱: `from`, `to` ✱, `kind` ✱ (`hosts`, `routes`, `connects-to`), `description` ✱.

### 7.5 Use case: `use-case`

**What it is.** One actor's goal, reached through the system step by step, each step taken by an actor or by the system, with the branches the code has (what happens if the card is declined).

**Use it when.** You can name who wants what and the code shows the steps. It is the view to read to understand how the parts work together for a purpose.

**Not for.** A person's whole experience, including what happens outside the system and between visits (use `user-journey`). A single callable entry point (use `operation`). What the system is able to do in general (use `capability`).

### 7.6 User journey: `user-journey`

**What it is.** A person's experience over time: stages, each with the context they are in, the touchpoint they use, what they do and what comes of it.

**Use it when.** Documentation or the code shows an experience that spans several use cases, several touchpoints, or time away from the system: a customer who orders on Friday and collects on Saturday.

**Not for.** One goal reached in one sitting (use `use-case`). A feature in the abstract (use `feature`).

### 7.7 Capability: `capability`

**What it is.** What an area *can* do for someone, and who may ask for it: its responsibility, the operations that carry it out, and who has access.

**Use it when.** An area can do something for a caller and the code says who may ask: the answer to "what is this area for, to whoever calls it?".

**Not for.** How the behaviour works and where it stops (use `feature`). The call itself (use `operation`).

### 7.8 Feature: `feature`

**What it is.** A behaviour the product offers, with its outcome and the limits on it, and where it is implemented.

**Use it when.** Something a user would name ("sign in with GitHub", "refund before ready") has an outcome and constraints worth stating.

**Not for.** Who may ask for it (use `capability`). The entry points (use `operation`). Wanted but not yet built behaviour (use `backlog`: a feature is true).

### 7.9 Operation: `operation`

**What it is.** The callable entry points an area exposes: routes, commands, handlers, messages, scheduled jobs. Each says whether it changes something or only reads, how a caller reaches it, who may call it, what it returns and how it can fail.

**Use it when.** An area has an interface that others call.

**Not for.** What the interface is for (use `capability` or `feature`). Promises about its shape that must not change (use `contracts`).

### 7.10 Actor: `actor`

**What it is.** Someone or something outside the system that pursues a goal through it: a person in a role, an outside system with goals of its own toward this one, or an agent that uses it. An actor is a role, never a named person: no personal names, addresses, account identifiers or credentials.

**Use it when.** A use case, journey or diagram names an actor. The same actor appears in many areas, so write it once, usually in the root, and refer to it (`.#actor/customer`).

**Not for.** Anything inside the system: a component, a job or an agent the system runs is a component. Infrastructure the system merely uses (a database, a broker) is an external component. People who care about the system but never use it (a funder, a regulator) are `stakeholders`.

`entities` ✱ ≥ 1: `id` ✱, `name` ✱ (the name other views show), `description` ✱ (who they are, in a sentence), `details` (the evidence in words: what the code does at each place it cites), `sources` ✱ (where the system knows about them: a role, a claim, a client credential, a webhook sender), `actorKind` ✱ (`person`, `external-system`, `agent`), `goals` (what they want, in their own terms, one per line, linking the views that serve each: what they want, not what the system does for them), `reach` (the channels the evidence shows), `notToBeConfusedWith` (who they are easily mistaken for, and the distinction). Their `description`, `goals`, `reach` and `notToBeConfusedWith` are Markdown (§5.4).

### 7.11 The fields of the behaviour views

`use-case`, `user-journey`, `capability`, `feature`, `operation` and `actor` hold `entities` ✱ ≥ 1 and `relatedViews` ✱ (a list, possibly empty) of `{ "ref": "<document>", "relationship": "<in words>" }`: how the views link to each other, so a reader can go from a feature to the operations that carry it. Every entity has `id` ✱, `name` ✱, `description` ✱ and `sources` ✱ (≥ 1), and:

| Kind | Entity fields |
| --- | --- |
| `use-case` | `actor` ✱ (the name shown), `actorRef` ✱, `goal` ✱, `preconditions` ✱, `postconditions` ✱, `flow` ✱ (steps), `alternatives` ✱ (branches, possibly none), `supportingActors` |
| `user-journey` | `persona` ✱, `actorRef` ✱, `goal` ✱, `stages` ✱ (≥ 2), `supportingActors` |
| `capability` | `responsibility` ✱, `operations` ✱ (≥ 1 source), `access` ✱ (who may ask, ≥ 1 line) |
| `feature` | `behavior` ✱, `outcome` ✱, `constraints` ✱ (possibly none), `implementation` ✱ (≥ 1 source) |
| `operation` | `entrypoint` ✱ (a source), `action` ✱ (`command` changes something, `query` only reads), `transport`, `authorization` ✱, `result` ✱, `failures` ✱ (possibly none) |

`actorRef` is a reference to an actor (`.#actor/customer`). A use-case **step**: `id` ✱, `actor` ✱ (the name shown), `action` ✱, `participantKind` ✱ (`actor` or `system`), `sources` ✱, and `actorRef`, which a step by an `actor` MUST have and a step by the `system` MUST NOT. An **alternative**: `atStep` ✱ (a step id of the same use case), `condition` ✱, `outcome` ✱, `sources` ✱. A journey **stage**: `id` ✱, `context` ✱, `touchpoint` ✱, `action` ✱, `outcome` ✱, `sources` ✱. `supportingActors`: `{ "name", "actorRef" }`.

---

## 8. Knowledge

### 8.1 The shape every record shares

Knowledge documents have `entities` ✱ (≥ 1), the records. Every record has `id` ✱, `title` ✱ and `summary` ✱, and may have:

| Field | Meaning |
| --- | --- |
| `details` | The full explanation, as Markdown: paragraphs, lists, bold, inline code, links, and references (§5.4) |
| `status` | Where the record stands; each kind has usual values |
| `origin` | A sentence, or `{ kind, by, date, reference, description }`: who or what asked, and where |
| `evidenceStatus` | `source-verified` (checked against the system), `documented` (written down, not checked) or `proposed` (intended, not yet true). Views have it too (§7) |
| `sources` | `[{ path, symbol }]` the record was read from (§10) |
| `links` | `[{ label, url \| path, description }]`: a URL, or a locator in the system |
| `relationships` | `[{ relation, ref \| path, description }]`: how this record relates to another record (`ref`) or to something in the system (`path`). `relation` is usually `relates-to`, `depends-on`, `part-of`, `affects`, `implements`, `verifies`, `verified-by`, `supersedes`, `resolved-by`, `blocks` or `documents` |

Where a field below is a *reference*, it is `{ "ref": "<record>" }` or `{ "path": "<locator>" }`, with an optional `description`.

### 8.2 Which kind to write

A record is written once, in the most specific area it belongs to, and referred to from elsewhere. A parent area never copies its children.

**Direction**

| Kind | What it holds | Use it when | Not for |
| --- | --- | --- | --- |
| `vision` | Why it exists, for whom, what success looks like, when to shut it down | At the root, once, to say why any of this is worth doing | What it must do (`requirements`); milestones (`roadmap`) |
| `stakeholders` | Who cares, what they want, how much say they have | Their wishes shape decisions | The people who use it (`actor`) |
| `risks` | What could go wrong, how likely and how bad, what is done about it | A possible event you are managing | Something already stopping work (`blockers`); a known limit (`limitations`) |
| `roadmap` | Milestones in order, with their goals and the backlog items they need | You want to say what comes when | How one piece is delivered (`plan`) |

**Requirements**

| Kind | What it holds | Use it when | Not for |
| --- | --- | --- | --- |
| `requirements` | What it must do for its users, why, and how anyone can tell | A need that a view will one day describe as true | Behaviour that exists (`feature`); how well (`quality-requirements`) |
| `quality-requirements` | How well it must run: availability, latency, capacity, security, privacy, cost, each measurable | A need with a number or a test | What it does (`requirements`) |
| `glossary` | Terms, what they mean here, what they must not be confused with | A word means something particular, in the most specific area that uses it | Who people are (`actor`) |

**Work**

| Kind | What it holds | Use it when | Not for |
| --- | --- | --- | --- |
| `backlog` | Work somebody wants done (an **item**): a feature, defect, debt, chore, spike or enabler, anchored to what it changes (§8.5) | Work is wanted and not yet done. Delete the item when a view describes the result as true | Work being done (`tasks`); a choice to make (`decisions`) |
| `plan` | A chosen way to deliver some backlog items: goal, scope, approach, steps | Somebody has decided how | Whether to do it (`decisions`) |
| `estimation` | How much something takes: a range, a unit, the assumptions | A number was asked for | Dates and milestones (`roadmap`) |
| `tasks` | Work in progress (a **task**): the item it is part of, its state, who has it and until when, what it waits for | The work has started | Wanted work (`backlog`) |
| `decisions` | Choices taken, and choices waiting on someone: context, options and their consequences, the choice and why | A choice has to be made or has been. An `open` one is waiting and shows on a waiting list | Work that is stopped (`blockers`) |
| `blockers` | What is stopped, by what, what would unblock it, and who can | Work cannot go on | Something that may go wrong (`risks`) |
| `teams` | Groups that own areas and take work: their members, by user id, the team each is part of, the areas each owns | Work is assigned to a group, or areas have owners who take work. Usually in the root area | People who care but take no work (`stakeholders`); outside users (`actor`) |

**Structure**

| Kind | What it holds | Use it when | Not for |
| --- | --- | --- | --- |
| `area` | What the area is for, and where its boundaries are. Its children are the areas below it, never listed here | For every area you maintain | The parts it is made of (`component`) |
| `contracts` | Promises made to something outside the area: an API, a message, a file format, a stored shape, and what may and may not change | Others depend on a shape you must not break | How the interface works (`operation`) |

**Verification, delivery and operation**

| Kind | What it holds | Use it when | Not for |
| --- | --- | --- | --- |
| `verification` | How a behaviour is checked: the criteria and the automated or manual checks | You want to say how anyone can tell it works | The results of a run: a reading, kept by the tool that ran it |
| `pipeline` | What the build pipeline does, in order: triggers, checks, what it blocks, what it does not check | A pipeline builds, tests or deploys the area | Where it ends up (`delivery`) |
| `delivery` | Where it runs and how a version gets there: each environment, how it is promoted, how it is rolled back | A deployable has more than one environment | The shape of the deployment (`deployment`) |
| `versions` | Released versions of an application, a contract or a stored format, and what changed | Someone depends on a version | What is deployed right now |
| `configuration` | Settings the code reads: key, type, default, whether secret, when a change takes effect. Never a secret's value | The code reads a setting | The value of a secret |
| `observability` | Signals it emits: what each means, unit, dimensions, who can read it, how long it is kept | It emits logs, metrics, traces or events | The readings themselves |
| `runbooks` | Procedures, step by step: set up, operate, diagnose, recover, roll back | Someone has to do it in order | Why it is done that way (`decisions`) |
| `limitations` | What it deliberately does not do or cannot do, with no promise to change | A reader would otherwise expect it | Wanted work (`backlog`); a possible failure (`risks`) |
| `contacts` | Who to reach about what, and how: roles and channels | Someone needs to ask | People's names and personal details |
| `references` | Outside specifications and documents it relies on, and why | The area depends on a document that is not its own | Documents inside the system (use a locator in `links`) |

### 8.3 The fields of each kind

Required fields are those beyond `id`, `title`, `summary`. The schema fixes each field's type; the few that are not text are `estimation`'s numbers, `configuration.sensitive` (true or false), `plan.steps` (`{ id, title, status }`) and the work fields of §8.5 (`rank`, `comments`, `assignee`, `partOf`, `members`, `parent`, `owns`).

| Kind | Required | Also |
| --- | --- | --- |
| `vision` | `problem` `outcome` | `audience` `nonGoals` `successMeasures` `fundedBy` `shutDownWhen` |
| `stakeholders` | `role` `interest` | `influence` `reach` |
| `risks` | `likelihood` `impact` | `mitigation` `owner` |
| `roadmap` | `target` `goals` | `items` (references) |
| `requirements` | `statement` | `rationale` `acceptanceCriteria` `priority` `realizedBy` |
| `quality-requirements` | `quality` `requirement` `measuredBy` | `met` |
| `glossary` | | `aliases` `notToBeConfusedWith` |
| `backlog` | `type` `origin`, and an anchor (§8.5) | `priority` `rank` `acceptanceCriteria` `expected` `observed` `reproduction` `compromise` `cost` `comments` |
| `plan` | `goal` | `scope` (references) `approach` `steps` `outOfScope` |
| `estimation` | `subject` (a reference) `unit` `likely` | `low` `high` `confidence` `method` `assumptions` `estimatedBy` `date` |
| `tasks` | `state` `partOf` | `assignee` `claimedUntil` `rank` `dependsOn` `branch` `pullRequest` `comments` |
| `decisions` | `status` `context` | `options` `decision` `rationale` `decidedBy` `decidedOn` `waitingOn` `blocks` |
| `blockers` | `blocked` `unblockWhen` | `cause` `canUnblock` `since` |
| `teams` | `members` | `parent` `owns` |
| `area` | `purpose` | `boundaries` |
| `contracts` | `contractType` | `consumers` `guarantees` `compatibility` `definition` |
| `verification` | `criteria` `checks` | `subject` |
| `pipeline` | `trigger` `checks` | `blocks` `duration` `notChecked` `secrets` |
| `delivery` | `environment` `rollback` | `purpose` `deployedBy` `promotedFrom` `approvals` |
| `versions` | `version` `versionOf` | `date` `changes` |
| `configuration` | `key` `type` `sensitive` | `default` `scope` `takesEffect` `validation` |
| `observability` | `signalType` `meaning` | `name` `unit` `dimensions` `access` `retention` `cadence` `excludes` |
| `runbooks` | `purpose` `steps` | `when` `verify` |
| `limitations` | `impact` | `workaround` |
| `contacts` | `role` `channel` | `responsibleFor` `hours` `escalation` |
| `references` | `relevance` | `url` `citation` |

### 8.4 What the data means

- A **decision** with `status` `open` is waiting on someone: `waitingOn` says whom and `blocks` what. Other usual statuses: `accepted`, `rejected`, `superseded`.
- A **blocker** has `status` `open` until it is `resolved`.
- A **backlog** item is deleted once a view describes the work as true. A decision, plan, task or blocker that is done is deleted as well (a task with its item, if the item is finished); the history is the source's, not the zspace's.
- Configuration names its secrets and never gives their values. Contacts are roles and channels, never people. No document holds a person's name, address or contact details; where work must say who, it gives a user id (§8.5), which is not a personal detail.
- Knowledge describes what can be observed, built, checked or deployed. Measurements, test results and what is deployed right now belong to the tools that produce them.

### 8.5 Work

The **work kinds** are `backlog`, `tasks`, `plan`, `roadmap`, `blockers` and `teams`; a **work document** is a document of a work kind kept in a file of its own in the directory form. They are what a work tracker reads and writes (zeerah, for zazz), so they say exactly who and what.

- **The anchor rule.** Every `backlog` record has at least one `relationships` entry with `relation` `affects` whose `ref` names a record (an entity, a component or a requirement) in a document of kind `capability`, `feature`, `user-journey`, `use-case`, `operation`, `component`, `requirements` or `quality-requirements`: its **anchor**, what the item changes. Name the most specific; the rest follow from the views' `relatedViews`. An item without one is an error, found by the validator rather than the schema. An idea that has no view to change yet is written as a requirement first.
- An item's `type` is one of `feature`, `defect`, `debt`, `chore`, `spike`, `enabler`. Its usual statuses are `open` and `ready`; an item that is done is deleted.
- A task's `state` is one of `ready`, `doing`, `review`, `blocked`; a task that is done is deleted. Its `partOf` is `{ "ref": "<record>" }` naming the `backlog` record it is part of, or another `tasks` record, of which it is a subtask. `branch`, `pullRequest` and `dependsOn` (ids of tasks in the same document) say where the work is.
- An **assignee** is `{ "kind": "person" | "agent", "id": "<user id>" }`, or `{ "kind": "team", "ref": "<a teams record>" }`. `claimedUntil` is when the assignee's claim lapses, in UTC: `YYYY-MM-DDTHH:MM:SSZ`.
- A `teams` record has `members` (user ids, possibly none), `parent` (`{ "ref": "<another teams record>" }`) and `owns` (area ids).
- A **user id** is an opaque identifier issued by an identity service (zeedentity, for zazz): 1 to 128 letters, digits, `.`, `_`, `:` and `-`. It is not a personal detail: it is what may appear where §8.4 forbids names, addresses and contact details.
- `comments`, on `backlog` and `tasks` records, is a list of `{ "by": "<user id>", "at": "<UTC time>", "text": "<Markdown>" }`, oldest first. `rank`, on both, is a number: lower comes first among its siblings.
- A **time box** (a sprint, an iteration, a cycle) is not a kind. Work is grouped by `plan` and placed in time by `roadmap`, and moves by its state.

---

## 9. Extensions

Everything in a zspace is closed except where it says otherwise: a field the standard does not name is an error. To add your own, name it **`x-<id>-<name>`**, where `<id>` is an id that is yours and yours alone, such as `x-34141341-foobar`:

- Any object may carry fields of that form. No standard field will ever begin `x-`.
- The id keeps two producers' fields apart. It is any run of letters, digits, `.` and `_` that nobody else uses: a number you were given, a domain name written with dots, a registered handle. The standard does not hand them out.
- A document may have a kind of your own, named the same way (`x-34141341-sketch`). It has `kind` and `title`, and anything else its owner defines. Programs that do not know it ignore it.
- Names beginning `_` or `$` are reserved for programs and for the standard.

---

## 10. Sources, evidence and provenance

A **source** is `{ "path", "symbol" }`: where in the described system something was read from. `path` is a locator: a file path from the system's root, a page path of a website, or whatever the producer uses. `symbol` says what is there: a type, a function, a heading. A view needs at least one source; a source of a step, stage or alternative says what *that* was read from.

Sources are a promise to people: a reviewer can go to the cited place and check. The standard never requires a locator to resolve, since it describes a system that the zspace may be far from.

- A view's provenance is its sources, and, if it has one, its `evidenceStatus`.
- A record's is its `evidenceStatus` together with its sources and `origin`. A record that mixes the three statuses takes the weakest.
- A zspace that is well-formed is not thereby true. Whether it is true is checked by reading what it cites.

---

## 11. Versions and drafts

The format version is the entry document's `zspace`: `1`. **Version 1 is under development**, so it may still change. While it does, the entry document also says which draft of it the document follows: `"draft": 7`, the current one. Draft 7 added the work rules (§8.5): the `teams` kind, item types and the anchor rule, task states, `partOf`, assignees by user id, claims, comments and rank.

- A draft may change in any way, without notice. Nothing in it is promised.
- Each draft has its own schema, at `https://zazzcat.com/pearls/zspace/1/draft/<n>/`. A document is valid for the draft it names and for no other.
- A program supports a draft by its exact number, and reports a document of another draft instead of guessing ([Reading](companion-reading.md)).
- When version 1 is released, `draft` leaves the schema, the schema moves to `https://zazzcat.com/pearls/zspace/1/`, and a released document has no `draft`.
- Once released, version 1 does not change. A change that makes more documents valid and none invalid (a new optional field, a new kind) is made in version 2, which can say everything version 1 can.
- A program that does not know a version reports it and does not guess.

---

## 12. Open points

None at present. A question for the owner is a `decisions` record with `status` `open`, in this repository's [`decisions`](../../.zazzcat-com/parts/decisions.json) document, and shows on the explorer's *Waiting* list.

---
