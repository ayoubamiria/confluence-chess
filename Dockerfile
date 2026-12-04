FROM node:22-bookworm-slim
WORKDIR /app

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node public ./public
RUN mkdir -p /app/data && chown node:node /app/data

USER node
ENV HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/app/data/confluence.sqlite
EXPOSE 3000

CMD ["node", "server/index.js"]
