# The web app on your own server: no Lovable badge, your own domain.
FROM oven/bun:1.3.13 AS build
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun scripts/fetch-art.mjs && NITRO_PRESET=node-server bun run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
