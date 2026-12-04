FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends binwalk checksec \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --gid 10001 runner \
  && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin runner

WORKDIR /app
COPY --chown=10001:10001 server.js ./server.js
USER 10001:10001
ENV NODE_ENV=production PORT=4318
EXPOSE 4318
CMD ["node", "server.js"]
