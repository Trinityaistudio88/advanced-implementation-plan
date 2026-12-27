FROM oven/bun:1.3.13
WORKDIR /app
COPY --chown=bun:bun src/domain/ ./src/domain/
COPY --chown=bun:bun src/server/ ./src/server/
COPY --chown=bun:bun backend/contabo/ ./backend/contabo/
USER bun
EXPOSE 8080
CMD ["bun", "backend/contabo/server.ts"]
