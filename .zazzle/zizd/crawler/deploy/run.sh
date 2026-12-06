# Deploy the crawler from the build step's artifacts, as the legacy runner's deploy.sh does for it: refuse without
# CLOUDFLARE_API_TOKEN, without the artifacts, without the provision step's database id, or with a custom
# build command; then wrangler deploy of the bundle as it is (--no-bundle). A halt request (ZAZZLE_HALT_FILE) is honoured
# before the deploy, with exit 75.
#
# The crawler has no public route, so there is no smoke test of its own (the explorer's deploy checks /crawler, a page the
# explorer serves). The database, bucket and queues are created, and the schema applied, by the `provision` step before
# this one, whose DATABASE_ID is written into the configuration deployed.
#
# Configuration and secrets (.zazzle/zizd/README.md, "Configuration and secrets"): the rendered zeeconfig vars of
# .zazzle/zizd/crawler/zeeconfig go up as --var, and the secrets of .zazzle/zizd/crawler/zeecrets as --secrets-file.
#
# DEPLOY_DRY_RUN=1, for trying the step by hand only (no pipeline names it): no credentials needed, and
# `wrangler deploy --dry-run` instead of the deploy.
set -eu
export HOME=/tmp npm_config_cache=/tmp/.npm CI=1 WRANGLER_SEND_METRICS=false
art=${ZAZZLE_ARTIFACTS:-/zazzle/input/artifacts}/build
dry=${DEPLOY_DRY_RUN:-}
halted() { if [ -n "${ZAZZLE_HALT_FILE:-}" ] && [ -f "$ZAZZLE_HALT_FILE" ]; then echo "halting before $1: $(cat "$ZAZZLE_HALT_FILE")"; exit 75; fi; }
if [ -z "$dry" ] && [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then echo "refusing: CLOUDFLARE_API_TOKEN is needed" >&2; exit 1; fi
for f in src/index.js wrangler.jsonc zeeconfig.schema.json zeecrets.schema.json; do
  [ -e "$art/$f" ] || { echo "refusing: the build step's artifacts have no $f ($art)" >&2; exit 1; }
done
rm -rf /tmp/deploy && cp -R "$art" /tmp/deploy
cd /tmp/deploy
# The database is the one `provision` found or created, whatever id the repository's configuration holds.
dbid=$(cat "${ZAZZLE_ARTIFACTS:-/zazzle/input/artifacts}/provision/DATABASE_ID" 2>/dev/null || true)
case $dbid in ""|*[!0-9a-f-]*) echo "refusing: no database id from the provision step" >&2; exit 1 ;; esac
sed -i -E "s/(\"database_id\"[[:space:]]*:[[:space:]]*\")[^\"]*\"/\\1$dbid\"/" wrangler.jsonc
grep -q "\"database_id\": *\"$dbid\"" wrangler.jsonc || { echo "refusing: could not set the database id in wrangler.jsonc" >&2; exit 1; }
if grep -qE '"build"[[:space:]]*:' wrangler.jsonc; then echo "refusing: crawler/wrangler.jsonc has a build command" >&2; exit 1; fi
echo "deploying cyberspace-crawler $(cat BUILD 2>/dev/null || echo '?') with wrangler $(wrangler --version)${dry:+ (dry run)}"
# zeeconfig: zizd's `config` step has rendered the bucket for this pipeline's environment into
# $ZAZZLE_INPUT/zeeconfig/vars.json (names -> strings). Each becomes `--var NAME:VALUE` over the vars baked into
# wrangler.jsonc, which are the bootstrap; only names in the build's zeeconfig.schema.json are taken. No file, or an
# empty one: the baked vars are deployed unchanged.
set --
zcfile=${ZAZZLE_INPUT:-/zazzle/input}/zeeconfig/vars.json
if [ -s "$zcfile" ]; then
  node -e '
    const fs = require("fs"), v = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const allowed = Object.keys(JSON.parse(fs.readFileSync(process.argv[2], "utf8")).properties || {});
    for (const [k, x] of Object.entries(v)) {
      if (!allowed.includes(k)) { console.error("zeeconfig: ignoring " + k + " (not in the schema)"); continue; }
      if (typeof x !== "string" || /[\r\n]/.test(x)) throw new Error("zeeconfig vars.json: bad value for " + k);
      console.log(k + ":" + x);
    }' "$zcfile" zeeconfig.schema.json > /tmp/zeeconfig.vars
  while IFS= read -r a; do set -- "$@" --var "$a"; done < /tmp/zeeconfig.vars
  echo "zeeconfig: $(($# / 2)) vars from $zcfile override the baked ones"
else
  echo "zeeconfig: no rendered vars; deploying the baked vars"
fi
# zeecrets: the Worker's secrets go up with this version (--secrets-file, additive: a secret not in the file is kept).
# Only the names in the build's zeecrets.schema.json are taken from what the step was given
# ($ZAZZLE_INPUT/secrets/.all.json), never the deploy's own credentials. Values only pass through a mode-600 file that
# is removed at once; the log gets the names.
secrets=
scfile=${ZAZZLE_INPUT:-/zazzle/input}/secrets/.all.json
if [ -s "$scfile" ]; then
  secrets=/tmp/zeecrets.json
  (umask 077 && node -e '
    const fs = require("fs"), all = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const names = Object.keys(JSON.parse(fs.readFileSync(process.argv[2], "utf8")).properties || {});
    const out = Object.fromEntries(Object.entries(all).filter(([k, v]) => names.includes(k) && typeof v === "string" && v !== ""));
    fs.writeFileSync(process.argv[3], JSON.stringify(out));
    console.error("zeecrets: secrets with this version: " + (Object.keys(out).sort().join(", ") || "none"));
  ' "$scfile" zeecrets.schema.json "$secrets")
  trap 'rm -f /tmp/zeecrets.json' EXIT
  [ "$(cat "$secrets")" != "{}" ] || { rm -f "$secrets"; secrets=; }
else
  echo "zeecrets: no secrets given; the Worker's secrets are left as they are"
fi

halted "the deploy"
if [ -n "$dry" ]; then
  wrangler deploy src/index.js --no-bundle -c wrangler.jsonc --dry-run "$@"
else
  wrangler deploy src/index.js --no-bundle -c wrangler.jsonc ${secrets:+--secrets-file "$secrets"} "$@"
fi
echo "cyberspace-crawler deployed${dry:+ (dry run)}"
