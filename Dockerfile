# syntax=docker/dockerfile:1

# ---- Stage 1: bundle the bot into a single JS file --------------------------
FROM node:22-slim AS build
WORKDIR /build
COPY package.json tsconfig.json ./
RUN npm install
COPY src ./src
RUN npm run typecheck && npm run build   # -> dist/index.js

# ---- Stage 2: Obsidian (real app) + bot, on a plain Xvfb desktop ------------
# Pinned linuxserver base — ships Obsidian 1.12.7 (>= 1.12.7, needed by the CLI),
# the Electron runtime libs, Xvfb and openbox. We DROP its Selkies/labwc desktop
# (which requires a GPU to composite and renders black on this GPU-less node) and
# run Obsidian on a plain Xvfb virtual display instead — rock-solid software
# rendering at a fixed resolution, the standard headless-Electron setup.
FROM lscr.io/linuxserver/obsidian:v1.12.7-ls137

# Node runtime for the bot (grammY is pure JS, no native deps).
COPY --from=node:22-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=build /build/dist /app/dist

# x11vnc for one-time GUI config (LiveSync creds, enable CLI, templates).
RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends x11vnc && \
    rm -rf /var/lib/apt/lists/*

# Disable the base image's labwc/Selkies streaming desktop + its X server by
# removing those longrun services from the s6 `user` bundle. Removed together
# they are all leaves (nothing we keep depends on them), so the graph stays
# valid. We KEEP the init-* one-shots (init-config depends on init-selkies-end —
# removing them would break core init); they just prep config dirs and exit.
# This leaves exactly the stack validated by hand: our own Xvfb + openbox +
# Obsidian, with no labwc/Selkies/GPU compositor involved.
RUN cd /etc/s6-overlay/s6-rc.d/user/contents.d && \
    rm -f svc-de svc-selkies svc-xorg svc-xsettingsd svc-dbus \
          svc-watchdog svc-nginx svc-pulseaudio svc-docker

# Our services (svc-xvfb, svc-openbox, svc-obsidian, svc-x11vnc, teledian-bot),
# the openbox maximize rule, and the s6 wiring.
COPY root/ /
RUN chmod +x \
      /etc/s6-overlay/s6-rc.d/svc-xvfb/run \
      /etc/s6-overlay/s6-rc.d/svc-openbox/run \
      /etc/s6-overlay/s6-rc.d/svc-obsidian/run \
      /etc/s6-overlay/s6-rc.d/svc-x11vnc/run \
      /etc/s6-overlay/s6-rc.d/teledian-bot/run
