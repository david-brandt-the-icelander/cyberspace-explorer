# Agents

The zspace-explorer: a page (`index.html`) that shows a system's zspace, and the Cloudflare Worker (`worker/`) that serves it at cyberspace-explorer.com, signs readers in through icelander.net when that is required, and connects their GitHub repositories; with the crawler (`crawler/`), the VS Code extension (`vscode/`), `cyberspace-generator` (`crates/`) and the zspace standard (`docs/standard/`). [README.md](README.md) says how it is used and how it works.

- `index.html` is the whole page, with no build step. Keep it working when opened as a plain file, without the Worker.
- `npm test` runs the Worker's tests (`test/app.test.js`, `test/identity.test.js`, `test/space-api.test.js`), those of Cyberspace's pure functions in `index.html` (`test/space.test.js`), the VS Code extension's (`vscode/test/`) and the crawler's (`crawler/test/`); the CI/CD container runs them, with the Rust checks, on every branch tip and before every deploy. There is no GitHub Actions: CI, deploys and releases run in a container defined in [`cyberspace-explorer/` of continuous_integration_and_delivery](https://github.com/david-brandt-the-icelander/continuous_integration_and_delivery/tree/main/cyberspace-explorer), a private repository ([`.zazzcat-com/parts/pipeline.json`](.zazzcat-com/parts/pipeline.json), README.md "Deploying"). Don't add a workflow under `.github/`.
- `vscode/` is the VS Code extension: plain JavaScript, no build, hosting `index.html` in a webview through `window.cyberspaceWorkspace`. A change to how the page starts, loads or themes itself must keep it working there (`vscode/README.md`).
- Every colour of Flat is a token with a light value in `:root` and a dark one in the dark block, `:root[data-theme="dark"], :root.space` (decision `theme-switch`). Cyberspace is always dark: its `--space-*` tokens have one value, the dark one, and while it shows `html.space` takes the dark block (decision `space-gibson-look`).
- `crates/` is the Rust workspace for `cyberspace-generator` and the `zspace` crate it is built on, which checks a zspace (its conformance tests are the validation companion's cases): run `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace` after changing it. When `docs/standard/tools/check.py` or the standard's schemas change, change `crates/zspace` to match and add a case to `crates/zspace/tests/conformance.rs`.
- No secrets in the repository: the Worker's secrets are set on Cloudflare (`wrangler.jsonc` names them).

## The zspace: this repository's description of itself

Each area of the system documents itself in this repository's zspace, `.zazzcat-com/zspace.json`, in the directory form: one document per file, at `.zazzcat-com/parts/<area>/<id>.json` (the root area's files are directly in `parts/`, a state diagram's is its machine's name). The areas are the root, `crates`, `crawler`, `test`, `vscode` and `worker`. The format is [the zspace metadata standard](docs/standard/zspace-metadata-standard.md), and its JSON Schema is [`docs/standard/zspace.schema.json`](docs/standard/zspace.schema.json). The standard's section 6 says which kind of document to write for what, and sections 7 and 8 say when to use each and what to use instead.

- Read an area's documents before changing it. Update them in the same commit as the code they describe, and delete one that stops applying.
- What an area does, offers and exposes goes in its views (`use-case`, `user-journey`, `capability`, `feature`, `operation`); how it is built in `component`, `class`, `state` and `deployment`; who uses it in the root's `actor` view. What it intends, promises and needs (requirements, backlog, decisions, blockers, contracts, verification, delivery, configuration, runbooks, limitations and the rest) goes in knowledge documents. Wanted work is a `backlog` record in the area that will own it, and a question only the owner can answer is a `decisions` record with `status: open`.
- Actors are records of the root's `actor` view, and other documents refer to them (`.#actor/reader`). References are `<area>#<document>[/<record>]`, as in the standard; a path to the system's own files is a locator.
- Your own fields are `x-<id>-<name>`; nothing else outside the standard's names is allowed.
- Before finishing, run the checker from the repository root: `cargo run -q -p cyberspace-generator -- validate`, or the reference checker, with the `jsonschema` package installed:

```bash
python3 docs/standard/tools/check.py .zazzcat-com/zspace.json
```

The skills in `Meta/Agents/Skills`, the rules in `Meta/Agents/Knowledge` and the fictional example in `Meta/Agents/Examples` come from <https://github.com/david-brandt-the-icelander/human-assisted-software-development> (`Agents/Skills`, `Agents/Knowledge`, `Agents/Examples`). Change them there and copy them here, so there is one version. They write zspace documents, and name the checker `Meta/Agents/Zspace/check.py`: in this repository the standard is the source of the checker and the schemas, so the checker is `docs/standard/tools/check.py`. `docs/standard/generators/dev.py` rebuilds `.dev` files as a zspace.
