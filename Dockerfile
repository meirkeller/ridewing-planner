FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS workspace
WORKDIR /app
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY web/package.json web/

FROM workspace AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm test

# Only Fastify and its pure JavaScript dependencies are needed at runtime.
FROM workspace AS production
RUN pnpm --filter ridewing-planner-server install --prod --frozen-lockfile && mkdir /data

FROM node:26-bookworm-slim
WORKDIR /app
COPY --from=production --chown=65532:65532 /data /data
COPY --from=production /app/node_modules ./node_modules
COPY --from=production /app/server/node_modules ./server/node_modules
COPY server/package.json ./server/
COPY server/src ./server/src
COPY --from=build /app/web/dist ./web/dist
ENV NODE_ENV=production
USER 65532:65532
EXPOSE 8080
CMD ["node", "server/src/index.ts"]
