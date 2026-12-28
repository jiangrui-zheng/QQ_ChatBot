FROM node:24-bookworm-slim
ENV NODE_ENV=production BIND_ADDRESS=0.0.0.0 DATA_DIR=/data
WORKDIR /app
RUN mkdir -p /data && chown node:node /data /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node src/ src/
COPY --chown=node:node persona/ persona/
COPY --chown=node:node roleplay.md ./
COPY --chown=node:node web/ web/
COPY --chown=node:node scripts/ scripts/
COPY --chown=node:node test/ test/
RUN node --test test/*.test.mjs
EXPOSE 8080
CMD ["node","src/main.mjs"]
