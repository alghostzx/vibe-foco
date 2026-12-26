# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app

# Native build toolchain for better-sqlite3 on Alpine (amd64 & arm64)
RUN apk add --no-cache python3 make g++
RUN corepack enable && corepack prepare pnpm@11.7.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/

RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY packages/server packages/server
COPY packages/client packages/client

RUN pnpm build
RUN pnpm --filter @vibe-foco/server --prod deploy --legacy /app/prod

# ==========================================
# Production Runtime (non-root, slim Alpine)
# ==========================================
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    IMAGES_DIR=/data/images \
    DEFAULT_IMAGES_DIR=/app/default-images \
    CLIENT_DIST_DIR=/app/client/dist \
    TRUST_PROXY=1

COPY --from=builder --chown=node:node /app/prod /app
COPY --from=builder --chown=node:node /app/packages/client/dist /app/client/dist
COPY --chown=node:node data/images /app/default-images

# Prepare writable data & image cache dirs and seed default images if volume is empty
RUN mkdir -p /data/images /data/cache/images && \
    chown -R node:node /data

COPY --chown=node:node <<'EOF' /app/entrypoint.sh
#!/bin/sh
set -e
mkdir -p "${IMAGES_DIR:-/data/images}" "${IMAGE_CACHE_DIR:-/data/cache/images}"
if [ -z "$(ls -A "${IMAGES_DIR:-/data/images}" 2>/dev/null)" ] && [ -d /app/default-images ]; then
  cp -Rn /app/default-images/. "${IMAGES_DIR:-/data/images}/" 2>/dev/null || true
fi
exec node /app/dist/index.js
EOF
RUN chmod +x /app/entrypoint.sh

USER node
EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/app/entrypoint.sh"]
