# syntax=docker/dockerfile:1

# ---- Stage 1: bundle the bot into a single JS file --------------------------
FROM node:22-slim AS build
WORKDIR /build
COPY package.json tsconfig.json ./
RUN npm install
COPY src ./src
RUN npm run typecheck && npm run build   # -> dist/index.js

# ---- Stage 2: Obsidian (real app) + the bot in one image --------------------
# Pinned linuxserver base — Obsidian 1.12.7 (>= 1.12.7 required by the CLI).
# Runs as user `abc` (uid/gid 1000) with HOME=/config under s6-overlay v3.
FROM lscr.io/linuxserver/obsidian:v1.12.7-ls137

# Node runtime only — grammY is pure JS (no native deps), so the single node
# binary from the slim image is all we need. The base is Ubuntu (glibc), which
# runs the Debian-built node binary fine.
COPY --from=node:22-slim /usr/local/bin/node /usr/local/bin/node

# Bundled bot.
COPY --from=build /build/dist /app/dist

# s6 longrun service (root/etc/s6-overlay/s6-rc.d/teledian-bot/...) wired into
# the linuxserver `user` bundle so it starts with Obsidian and restarts with it.
COPY root/ /
RUN chmod +x /etc/s6-overlay/s6-rc.d/teledian-bot/run
