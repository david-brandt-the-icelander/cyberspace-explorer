# `.zazzle/zizd/`: cyberspace-explorer's zizd pipelines

The steps zazzle's builders and deployers run for this repository, written against zazzle's step-pipeline spec
(`src/macos/zazzle-pipeline/pipeline-spec.md`, sections 1–4). They take over from the legacy runner in
continuous_integration_and_delivery's `cyberspace-explorer/` (README.md, "Deploying"), which keeps running until the
cutover.

The repository has three pipelines, so each step is a folder `.zazzle/zizd/PIPELINE/STEP/` with a `Dockerfile` and a
`run.sh`. The one exception is `.zazzle/zizd/test/`, which the `site` and `crawler` pipelines share. The pipeline files
live in the orchestrator (`.zazzle/zizd/pipelines/david-brandt-the-icelander/cyberspace-explorer/PIPELINE.json`). The
files to put there are in [`pipelines/`](pipelines/) here (`site.json`, `crawler.json`, `generator.json`), and are the ones
shown below; `test/pipelines.test.js` checks that they name step folders that exist and that they match this README.
Registering them is the owner's: copy each file to the orchestrator's path above and add the config keys of the last table.

| Pipeline | Builds | Deploys | Steps |
|---|---|---|---|
| `site` | `main` | zspace's Worker (`wrangler.jsonc`) to zazzcat.com/apps/zspace and cyberspace-explorer.com | `test` → `build` → `provision` → `deploy` |
| `crawler` | `main` | the cyberspace-crawler Worker (`crawler/wrangler.jsonc`) | `test` → `build` → `provision` → `deploy` |
| `generator` | `main`, and `release/generator` as the environment `release` | in `release` only: the tag `generator-v<version>` and the GitHub release with the Linux binaries | `check` → `build` → `release` |

## The steps

| Step folder | Phase | Image | What it does | Leaves in `/zazzle/output` |
|---|---|---|---|---|
| `test` | build | `node:22.21.1-bookworm-slim`, python3 with jsonschema 4.26.0 | `npm test`: the Worker, the page's pure functions, the VS Code extension and the crawler (whose tests check its views against the skills' schemas with Python's jsonschema) | nothing |
| `site/build` | build | `node:22.21.1-bookworm-slim`, wrangler 4.156.1 | `wrangler deploy --dry-run --outdir` of `wrangler.jsonc` | `worker/` (the bundle: `index.js` and the modules it imports as text), `wrangler.jsonc`, `zeeconfig.schema.json`, `zeecrets.schema.json`, `BUILD` |
| `provision` | deploy (`deploys: true`) | the same as the deploy steps | creates what the two Workers share if it is missing: the D1 database `cyberspace`, the R2 bucket `cyberspace`, the queues `cyberspace-scans` and `cyberspace-scans-failed`; then applies `crawler/schema.sql` (every statement `IF NOT EXISTS`). A second run changes nothing | `DATABASE_ID` |
| `site/deploy` | deploy | the same, with curl | from the build's artifacts only: `provision`'s `DATABASE_ID` written into `wrangler.jsonc`, `wrangler deploy worker/index.js --no-bundle` with the zeeconfig vars and zeecrets secrets (below, "Configuration and secrets"), then the smoke test (`https://zazzcat.com/apps/zspace/` and `https://cyberspace-explorer.com/` say `<title>zspace</title>` and their `/auth/me` answers, `/crawler` says "cyberspace-crawler"), and `wrangler rollback` if it fails | nothing |
| `crawler/build` | build | `node:22.21.1-bookworm-slim`, wrangler 4.156.1 | `npm ci --prefix crawler`, then `wrangler deploy --dry-run --outdir` of `crawler/wrangler.jsonc` | `src/` (the bundle, with `@anthropic-ai/sdk` inside it), `wrangler.jsonc` (the crawler's), `zeeconfig.schema.json`, `zeecrets.schema.json`, `BUILD` |
| `crawler/deploy` | deploy | the same | from the build's artifacts only: `provision`'s `DATABASE_ID` written into `wrangler.jsonc`, `wrangler deploy src/index.js --no-bundle` with the zeeconfig vars and zeecrets secrets | nothing |
| `generator/check` | build | `rust:1.100.0-slim-bookworm`, clippy, rustfmt, Python's jsonschema 4.26.0 | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`, `cargo test --workspace --locked`, `cyberspace-generator validate` | nothing |
| `generator/build` | build | `rust:1.100.0-slim-bookworm`, musl-tools, zig 0.17.1, cargo-zigbuild 0.24.1 | in `release` only: the static Linux binaries for both CPU types (the machine's own musl target with cargo, the other with cargo-zigbuild), each checked for its CPU and for static linking, and `--version` checked. On `main` it builds nothing. | `dist/cyberspace-generator-{x86_64,aarch64}-unknown-linux-musl`, `dist/SHA256SUMS`, `VERSION`, `BUILD` |
| `generator/release` | deploy (`deploys: true`) | `debian:12.12-slim`, curl, jq | in `release` only, from the build's artifacts: reads the version from `Cargo.toml` (it must be the build's), creates the tag `generator-v<version>` at the commit, creates the draft release with generated notes, uploads the two Linux binaries, merges their lines into `SHA256SUMS`, and publishes the draft once all four binaries are there | nothing |

Every Rust step keeps cargo's registry and target directory in `/tmp`. Every step works on a copy of the repository in
`/tmp`, because the input is read-only.

The deploy and release steps:

- **Credentials.** They refuse without their credentials (`CLOUDFLARE_API_TOKEN`, or `GITHUB_TOKEN`) and
  without the build's artifacts. Outside the `release` environment the release step does nothing and succeeds. It refuses artifacts of another
  commit, and binaries that do not match the build's `SHA256SUMS`.
- **Never rebuild.** They deploy what `/zazzle/input/artifacts/build/` holds and nothing else. The Worker steps also
  refuse without `provision`'s `DATABASE_ID`, or a configuration with a custom `build` command, which wrangler would
  run with the token.
- **Halting.** They check `ZAZZLE_HALT_FILE` before each sub-step and exit **75** when asked to halt.
  - `site/deploy`: before the deploy. Once the Worker is deployed, the smoke test and its rollback always run, because
    they decide whether what was just deployed may stay.
  - `crawler/deploy`: before the deploy.
  - `generator/release`: before the tag, the draft, the uploads and publishing. A rerun picks up where it stopped.
- **Provisioning.** `provision` creates whatever of the database, bucket and queues is missing and applies
  `crawler/schema.sql`, whose statements are all `IF NOT EXISTS`. A changed column is a new statement there, applied on
  the next deploy; a rollback does not undo it.
- **Dry runs.** With `DEPLOY_DRY_RUN=1` (by hand only: no pipeline names it), they need no credentials and change
  nothing.
  - The Worker steps run `wrangler deploy --dry-run` on the artifacts. `site/deploy` smoke-tests the live site and only
    logs a rollback.
  - `generator/release` reads GitHub's public API without a token and says what it would do.

### The generator release, and what is left out

A release is made from the branch `release/generator`, the environment `release`. It takes the place of the
`generator-v*` tag that the owner pushed by hand:

1. Set `version` under `[workspace.package]` in `Cargo.toml`.
2. Merge to `main`.
3. Bring `release/generator` up to that commit.
4. The pipeline then runs `check`, builds the Linux binaries, and the release step creates the tag itself.

If the tag already exists at another commit, the step refuses until the version is raised. If the release is already
published, there is nothing to do.

**The macOS half is not a step yet.** It needs a macOS VM step (Tart), which zazzle does not have. Until it has one,
the release stays a draft after the Linux half, which consumers never see, and the owner finishes it on the Mac as
today:

```bash
cyberspace-explorer/release-macos.sh generator-v<version>
```

Run it from a checkout of continuous_integration_and_delivery. It builds and adds the two macOS binaries, completes
`SHA256SUMS` and publishes the release. It clones the tag, which the release step has already created. Once there is a
Tart step, it becomes a `build-macos` step before `release`, with `"platform"`/`"runner"` for the VM, and the release
step publishes in one go.

## The pipeline files

`site`:

```json
{
  "id": "david-brandt-the-icelander/cyberspace-explorer:site",
  "repos": ["https://github.com/david-brandt-the-icelander/cyberspace-explorer.git"],
  "paths": ["index.html", "worker", "wrangler.jsonc", "docs/cyberspace-protocol.md", "crawler/src", "crawler/test", "test", "vscode", "package.json", ".zazzle/zizd/test", ".zazzle/zizd/provision", ".zazzle/zizd/site"],
  "steps": [
    { "name": "test", "path": ".zazzle/zizd/test" },
    { "name": "build", "path": ".zazzle/zizd/site/build" },
    { "name": "provision", "path": ".zazzle/zizd/provision", "config": ["CLOUDFLARE_API_TOKEN"], "deploys": true },
    { "name": "deploy", "path": ".zazzle/zizd/site/deploy", "config": ["CLOUDFLARE_API_TOKEN"],
      "zeeconfig": ".zazzle/zizd/site/zeeconfig", "zeecrets": ".zazzle/zizd/site/zeecrets" }
  ],
  "supersede": true,
  "halt": { "deployment": "should" }
}
```

`crawler`:

```json
{
  "id": "david-brandt-the-icelander/cyberspace-explorer:crawler",
  "repos": ["https://github.com/david-brandt-the-icelander/cyberspace-explorer.git"],
  "paths": ["crawler", "package.json", ".zazzle/zizd/test", ".zazzle/zizd/provision", ".zazzle/zizd/crawler"],
  "steps": [
    { "name": "test", "path": ".zazzle/zizd/test" },
    { "name": "build", "path": ".zazzle/zizd/crawler/build" },
    { "name": "provision", "path": ".zazzle/zizd/provision", "config": ["CLOUDFLARE_API_TOKEN"], "deploys": true },
    { "name": "deploy", "path": ".zazzle/zizd/crawler/deploy", "config": ["CLOUDFLARE_API_TOKEN"],
      "zeeconfig": ".zazzle/zizd/crawler/zeeconfig", "zeecrets": ".zazzle/zizd/crawler/zeecrets" }
  ],
  "supersede": true,
  "halt": { "deployment": "should" }
}
```

`generator`:

```json
{
  "id": "david-brandt-the-icelander/cyberspace-explorer:generator",
  "repos": ["https://github.com/david-brandt-the-icelander/cyberspace-explorer.git"],
  "paths": ["crates", "Cargo.toml", "Cargo.lock", ".zazzcat-com", "docs/standard", ".zazzle/zizd/generator"],
  "steps": [
    { "name": "check", "path": ".zazzle/zizd/generator/check" },
    { "name": "build", "path": ".zazzle/zizd/generator/build" },
    { "name": "release", "path": ".zazzle/zizd/generator/release", "deploys": true }
  ],
  "environments": {
    "release": { "branch": "release/generator", "config": { "release": ["GITHUB_TOKEN"] } }
  },
  "supersede": true,
  "halt": { "deployment": "should" }
}
```

Notes on these files:

- **`paths`.** The explorer's Worker imports `crawler/src/address.js` and `store.js`, and the crawler's tests are part
  of `npm test`, so `crawler/` changes run `site` too. `generator` includes `.zazzcat-com/` and `docs/standard/` because
  `cyberspace-generator validate` checks the one and carries the other's schemas.
- **Order between the Workers.** The two Workers' pipelines are independent. The legacy runner deployed the explorer
  first and then the crawler, but neither needs the other to be deployed first: they share a database, a bucket and a
  queue, which whichever pipeline deploys first creates in its `provision` step.
- **Deployers.** A deployer for this repository serves these three pipeline ids:
  - `david-brandt-the-icelander/cyberspace-explorer:site`
  - `david-brandt-the-icelander/cyberspace-explorer:crawler`
  - `david-brandt-the-icelander/cyberspace-explorer:generator@release`

  A deployer that also serves the base `generator` (one serving `*/*:*`) runs its release step, which does nothing and succeeds.

## Configuration and secrets

The Workers' own configuration is in zeeconfig and their secrets in zeecrets, for the tenant `t-zazzcat` (the tenant
whose deployers run these pipelines; icelander.net `docs/zeeconfig.md`, "How a service uses it" and "zizd
registration"). Each Worker pipeline's deploy step names its two folders, and zizd's `config` step fetches and validates
both before anything is built.

| Pipeline | zeeconfig bucket: keys | zeecrets bundle: names |
|---|---|---|
| `site` (`site/zeeconfig`, `site/zeecrets`) | `zspace`: `PUBLIC_URL`, `LEGACY_URLS`, `REQUIRE_SIGN_IN`, `ACCOUNTS_JWKS`, `ADMIN_TENANT` (optional) | `zspace`: `SESSION_SECRET` (required), `ZSPACE_GITHUB_CLIENT_ID` + `ZSPACE_GITHUB_CLIENT_SECRET`, `GITHUB_CLIENT_ID` + `GITHUB_CLIENT_SECRET` (each pair optional) |
| `crawler` (`crawler/zeeconfig`, `crawler/zeecrets`) | `cyberspace-crawler`: `USER_AGENT`, `AI_MODEL`, `PAUSE_MS` (optional) | `cyberspace-crawler`: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITLAB_TOKEN` (all optional) |

- **Deploy-time only.** The build copies both schemas into its artifacts. The deploy step passes the rendered vars
  (`$ZAZZLE_INPUT/zeeconfig/vars.json`) as `wrangler deploy --var`, over the vars baked into `wrangler.jsonc`. It uploads
  the secrets the step was given (`$ZAZZLE_INPUT/secrets/.all.json`) with the version, through `--secrets-file`, which adds
  to the existing secrets and never removes one. In both cases it takes only the names in the schema, so the deploy's own
  `CLOUDFLARE_API_TOKEN` never becomes a Worker secret. Neither Worker reads zeeconfig at runtime.
- **The baked vars are the bootstrap.** Without rendered vars, the deploy uploads the values in `wrangler.jsonc`.
  `test/pipelines.test.js` checks those values against the schemas.
- **The crawler's `GITHUB_TOKEN` is its own** read-only token, from its bundle. It is not the builder's `GITHUB_TOKEN`,
  and not the `generator` release's, which comes from `zizd-shared`.
- **What stays in the wrangler configurations, and why:** `account_id`, the routes, the service binding `ACCOUNTS`,
  the D1 database, the R2 bucket, the queues, the crons and the CPU limit. Wrangler needs these Cloudflare bindings and
  deployment settings at build time, and they do not vary by environment (decision `zeecrets-zeeconfig`).
  `DEV_SIGN_IN` is never set in a deployment: it works only on a local host, in a git-ignored `.dev.vars`.
- **Local development.** `wrangler dev` reads the secrets from a git-ignored `.dev.vars`. To fill it from the bundle
  with a key that may read it: `zeecrets get --bundle zspace --env production --format env > .dev.vars` (for the crawler,
  `--bundle cyberspace-crawler`, and `crawler/.dev.vars`).

## Config keys

These are names only. The values are in the tenant's zeecrets, which zazzle reads with the tenant key (zazzle's
`pipeline-spec.md`, "Sources"), never here.

| Key | Steps | zeecrets bundle | What it needs |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | `site` and `crawler`: `provision`, `deploy` | `zizd-shared-deploy` (every deployer of the tenant; no builder) | Account: Workers Scripts, D1, Workers R2 Storage and Queues: Edit. Zone: Workers Routes: Edit on cyberspace-explorer.com and zazzcat.com, DNS: Edit on cyberspace-explorer.com. |
| `GITHUB_TOKEN` | `generator` → `release`, in `release` | `zizd-shared`, the tenant-wide bundle (a `GITHUB_RELEASE_TOKEN` given to the pipeline wins) | Contents: write on this repository, to create the tag and the release. |

`CLOUDFLARE_ACCOUNT_ID` is not needed, because both configurations name `account_id`. The build-phase steps need no
key: the repository is public and every dependency comes from public registries. The builder's own `GITHUB_TOKEN` and
z3 keys (`shared.json`) are zazzle's and reach no step.

## Trying it by hand

Each step was run with the spec's recipe ("Trying a step by hand"), each step's output copied into the next one's
`/zazzle/input/artifacts/STEP/`. The deploy and release steps were run only without credentials (they refuse), with
a halt file (exit 75) and with `DEPLOY_DRY_RUN=1`. For example, to try the explorer's deploy as a dry run after its
build:

```bash
docker build -t try-site-deploy .zazzle/zizd/site/deploy
docker run --rm --user "$(id -u):$(id -g)" -v "$t/input:/zazzle/input:ro" -v "$t/output:/zazzle/output" \
  -e ZAZZLE_STEP=deploy -e ZAZZLE_STAGE=deploy -e ZAZZLE_ARTIFACTS=/zazzle/input/artifacts \
  -e DEPLOY_DRY_RUN=1 try-site-deploy
```

## What goes at cutover

Not removed yet. These go once the pipelines are registered and have deployed:

- **The legacy runner.** The folder `cyberspace-explorer/` of continuous_integration_and_delivery (its `Dockerfile`,
  `docker-compose.yml`, `scripts/` and the watcher container on the owner's machine). `release-macos.sh` stays
  until there is a Tart step.
- **This repository's description of it.** README.md "Deploying", `.zazzcat-com/parts/pipeline.json` and the runbooks `set-up-ci`
  and `release-generator` describe the legacy runner and change with the cutover.
- **Branch protection.** The commit statuses `ci/cyberspace-explorer` and `deploy/cyberspace-explorer` come from the
  legacy runner. Pull-request checks are deferred in zizd, so the required status check goes until they exist.
