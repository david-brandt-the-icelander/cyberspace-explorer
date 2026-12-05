# The `provision` step of cyberspace-explorer's `site` and `crawler` pipelines (deploys: true, the first deploy-phase
# step): creates the D1 database, R2 bucket and queues the two Workers share if they are missing, applies
# crawler/schema.sql, and leaves the database's id for `deploy`. Needs CLOUDFLARE_API_TOKEN. wrangler is the build
# steps' version.
FROM node:22.21.1-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && npm install -g --no-audit --no-fund wrangler@4.156.1 && npm cache clean --force
COPY run.sh /run.sh
CMD ["sh", "/run.sh"]
