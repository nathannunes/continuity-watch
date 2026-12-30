FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY --chown=node:node server.mjs catalog.mjs ./
COPY --chown=node:node public ./public
USER node
ENV NODE_ENV=production BIND=0.0.0.0 PORT=8080 DB_PATH=/data/continuity.sqlite
EXPOSE 8080
VOLUME ["/data"]
CMD ["node","server.mjs"]
