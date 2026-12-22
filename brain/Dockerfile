FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY brain/*.js brain/
COPY games/*.js games/
COPY games/forever/raid.json games/forever/
COPY house/data.js house/
COPY scripts/battle-net.mjs scripts/wow-authorization.mjs scripts/wow-profile.mjs scripts/house-api.mjs scripts/
RUN chmod -R a+rX /app && mkdir /data && chown node:node /data
USER node
ENV HINA_DB=/data/brain.sqlite HINA_BIND=0.0.0.0
VOLUME /data
EXPOSE 8787
CMD ["node","brain/server.js"]
