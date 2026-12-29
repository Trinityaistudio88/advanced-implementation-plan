FROM oven/bun:1.3.13
WORKDIR /app
COPY backend/contabo/sandbox/package.json backend/contabo/sandbox/bun.lock backend/contabo/sandbox/bunfig.toml ./backend/contabo/sandbox/
RUN cd backend/contabo/sandbox && bun install --frozen-lockfile
COPY --chown=bun:bun src/domain/ ./src/domain/
COPY --chown=bun:bun src/server/ ./src/server/
COPY --chown=bun:bun backend/contabo/ ./backend/contabo/
USER bun
EXPOSE 8080
CMD ["bun", "backend/contabo/server.ts"]
