# Create the Cloudflare resources the explorer and the crawler share, if they are missing, and apply the crawler's
# schema. The first step of the deploy phase of both `site` and `crawler`, so either pipeline can deploy into an empty
# account. Every action is idempotent: a second run finds everything and changes nothing.
#   1. D1 database `cyberspace`: created if missing; its id is read either way.
#   2. R2 bucket `cyberspace`.
#   3. Queues `cyberspace-scans` and `cyberspace-scans-failed` (the dead-letter queue).
#   4. crawler/schema.sql applied to the database (every statement is IF NOT EXISTS).
# Leaves in /zazzle/output:
#   DATABASE_ID   the database's id, which the deploy steps write into the configuration they deploy
#
# The names are the ones in wrangler.jsonc and crawler/wrangler.jsonc; test/pipelines.test.js checks they agree.
# A halt request (ZAZZLE_HALT_FILE) is honoured before each change, with exit 75.
#
# DEPLOY_DRY_RUN=1, for trying the step by hand only (no pipeline names it): no credentials needed, nothing is created
# or applied, and DATABASE_ID is the one in crawler/wrangler.jsonc.
set -eu
export HOME=/tmp npm_config_cache=/tmp/.npm CI=1 WRANGLER_SEND_METRICS=false
out=${ZAZZLE_OUTPUT:-/zazzle/output}
dry=${DEPLOY_DRY_RUN:-}
db=cyberspace bucket=cyberspace queues="cyberspace-scans cyberspace-scans-failed"
halted() { if [ -n "${ZAZZLE_HALT_FILE:-}" ] && [ -f "$ZAZZLE_HALT_FILE" ]; then echo "halting before $1: $(cat "$ZAZZLE_HALT_FILE")"; exit 75; fi; }
if [ -z "$dry" ] && [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then echo "refusing: CLOUDFLARE_API_TOKEN is needed" >&2; exit 1; fi
src=$(ls -d /zazzle/input/repos/*/cyberspace-explorer | head -1)
cp -R "$src" /tmp/repo
cd /tmp/repo
# wrangler's account commands take the account from the environment, not from a configuration.
CLOUDFLARE_ACCOUNT_ID=$(sed -nE 's/^[[:space:]]*"account_id"[[:space:]]*:[[:space:]]*"([0-9a-f]{32})".*/\1/p' crawler/wrangler.jsonc | head -1)
[ -n "$CLOUDFLARE_ACCOUNT_ID" ] || { echo "crawler/wrangler.jsonc names no account_id" >&2; exit 1; }
export CLOUDFLARE_ACCOUNT_ID
echo "provisioning in account $CLOUDFLARE_ACCOUNT_ID with wrangler $(wrangler --version)${dry:+ (dry run)}"

ensure() { # ensure WHAT CHECK-COMMAND CREATE-COMMAND: run CREATE when CHECK fails
  what=$1 check=$2 create=$3
  if eval "$check" >/dev/null 2>&1; then echo "exists: $what"; return; fi
  if [ -n "$dry" ]; then echo "dry run: would create $what"; return; fi
  halted "creating $what"
  eval "$create"
  echo "created: $what"
}

db_id() { wrangler d1 list --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).find(x=>x.name===process.argv[1]);if(!d)process.exit(1);console.log(d.uuid)})' "$db"; }

ensure "D1 database $db" db_id "wrangler d1 create $db"
ensure "R2 bucket $bucket" "wrangler r2 bucket info $bucket" "wrangler r2 bucket create $bucket"
for q in $queues; do
  ensure "queue $q" "wrangler queues info $q" "wrangler queues create $q"
done

if [ -n "$dry" ]; then
  id=$(sed -nE 's/.*"database_id"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' crawler/wrangler.jsonc | head -1)
  echo "dry run: would apply crawler/schema.sql to $db"
else
  id=$(db_id) || { echo "D1 database $db is not listed after creating it" >&2; exit 1; }
  # The schema goes to the database just found, not to whatever id the repository's configuration holds.
  sed -i -E "s/(\"database_id\"[[:space:]]*:[[:space:]]*\")[^\"]*\"/\\1$id\"/" crawler/wrangler.jsonc
  halted "applying the schema"
  wrangler d1 execute "$db" --remote --yes --file crawler/schema.sql -c crawler/wrangler.jsonc
  echo "applied crawler/schema.sql to $db"
fi
case $id in *[!0-9a-f-]*|"") echo "not a database id: '$id'" >&2; exit 1 ;; esac
echo "$id" >"$out/DATABASE_ID"
echo "provisioned: $db is $id${dry:+ (dry run)}"
