# syntax=docker/dockerfile:1.7
FROM node:26-alpine AS builder

RUN npm install --global pnpm@12.29.0

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages ./packages

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm build
RUN pnpm --filter @reaatech/media-pipeline-mcp-server --prod deploy --frozen-lockfile /prod/media-pipeline-mcp

FROM node:26-alpine AS production

RUN apk add --no-cache curl ffmpeg

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080

WORKDIR /app

COPY --from=builder --chown=node:node /prod/media-pipeline-mcp ./

RUN mkdir -p /app/artifacts && chown node:node /app/artifacts

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl --fail --silent --show-error http://127.0.0.1:8080/health || exit 1

CMD ["node", "dist/cli.js"]
