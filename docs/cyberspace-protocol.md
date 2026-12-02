# How a website tells the crawler what it is

How a website tells the crawler what it is, so the zspace-explorer can show it from its own description instead of an inferred one. A website describes itself as a zspace, as the [zspace metadata standard](standard/zspace-metadata-standard.md) defines.

## The fixed address

```
https://<host>/.well-known/zazzcat-com/zspace.json
```

The crawler asks every website it visits for this file first, before it reads anything else on the site. The path follows RFC 8615 (well-known URIs). The crawler obeys the site's robots.txt for this path as for any other, so a site that disallows the crawler cannot publish one.

How often the file is fetched again is set by its own HTTP caching headers (`Cache-Control: max-age`, `Expires`, `ETag`, `Last-Modified`). The crawler sends conditional requests, so an unchanged file costs one `304 Not Modified`.

## The file

```json
{
  "zspace": 1,
  "draft": 7,
  "name": "Festi hf.",
  "documents": [
    { "file": "component.json" },
    { "file": "shop/use-case.json" },
    { "file": "shop/vision.json" }
  ],
  "related": [
    { "location": "https://github.com/festi/website", "relation": "source" },
    { "location": "https://n1.is", "relation": "subsidiary" },
    { "location": "https://kronan.is", "relation": "subsidiary" }
  ],
  "noAi": ["/minar-sidur", "/umsoknir"]
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `zspace`, `draft` | yes | The format version, `1`, and the draft of it, `7` (this crawler also reads `6`). A file with another draft is refused, not guessed at. |
| `name` | yes | What to call the site, at most 200 characters. |
| `documents` | yes | The site's documents: embedded in the file, or named by `file`, a path relative to the entry document that stays inside its directory (at most 500). A website cannot be listed, so a `directory` is refused. An empty list is allowed. |
| `related` | no | Other addresses that belong together with this one, each by `location` (an absolute URL) and with how: `subsidiary`, `parent`, `sibling`, `partner`, `same-owner`, `service`, `source` or `other`. A `source` that is a repository on github.com or gitlab.com is added to the crawler's list and read from its git history. The others are suggested to the explorer's admin, not crawled automatically. A related zspace named by `#name` is not followed. |
| `noAi` | no | Path prefixes whose pages the crawler's AI step must not read. The crawler still counts them, so their place is known, but their text is never sent to a model. |

A site that gives documents is shown as it describes itself. A site that gives none, only `related` or `noAi`, is read like any other site, and the crawler infers its documents without reading the `noAi` sections.

## What a document holds

Each document is of one of the kinds the standard defines: a component, class, state or deployment diagram, a use case, user journey, capability, feature, operation or actor, or a knowledge document (vision, backlog, decisions and the rest), with an `area` and an `id`. A path a document cites as a `source` names a page of the site, such as `/frettir`, instead of a file in a repository.

## When a site publishes nothing

Most sites will not publish an entry document. For those, the crawler reads what the site makes public anyway: its robots.txt and sitemaps, its front page and a sample of pages in each section, its DNS records and its registration (RDAP). An AI step then infers a zspace from that, marked as proposed or documented and with a confidence for each section. A site that publishes the entry document is shown as it describes itself, and nothing about it is inferred.

## The crawler

- **User agent:** `cyberspace-crawler/1.0 (+https://cyberspace-explorer.com/crawler)`.
- **robots.txt:** obeyed for every request to the site, matched on the token `cyberspace-crawler`. To keep it out:

  ```
  User-agent: cyberspace-crawler
  Disallow: /
  ```

- **Pace:** one request at a time per site, with a pause between them, and at most a few dozen pages per run.
- **Caching:** the crawler keeps each response's validators and lifetime and revalidates instead of refetching.
- **What it does not do:** it doesn't log in, submit forms, run scripts or follow links outside the site. It doesn't try to get past a site that refuses it, such as one that answers 403.
