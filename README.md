# teledian

A Telegram bot that captures quick inputs (tasks, reading, shopping, ideas) into
an Obsidian **daily note**, categorized by hashtags via one-tap inline buttons.

It runs the **real Obsidian app** headless (built on `lscr.io/linuxserver/obsidian`)
with the **Self-hosted LiveSync** plugin, and injects entries through the bundled
**Obsidian CLI** (`obsidian-cli daily` / `daily:append`). Because the CLI drives
the running app, the Daily Notes + Templater template actually runs — so today's
note is created if missing and hashtags expand correctly. Obsidian and the bot
share one container (user `abc`, uid 1000), so the CLI and app share a session —
no cross-pod plumbing.

Entries are appended to the end of the daily note; the Templater template's last
heading must be `## Inbox` so they land under it.

## Display stack

The base image's Selkies/labwc desktop needs a GPU to composite and renders black
on a GPU-less node. This image **drops that desktop** and instead runs Obsidian on
a plain **Xvfb** virtual display (1920×1080, software rendering) with **openbox**
as a minimal WM (maximizes the window) and **x11vnc** on `:5900` for the one-time
GUI config. s6 services: `svc-xvfb`, `svc-openbox`, `svc-obsidian`, `svc-x11vnc`,
`teledian-bot`. Reach the GUI with `kubectl -n media port-forward svc/teledian
5900:5900` + any VNC client → `localhost:5900`.

## Architecture

```
Telegram ─long-poll─▶ grammY bot ─execFile─▶ obsidian-cli ─socket─▶ Obsidian (on Xvfb :1)
                                                                      │ LiveSync (E2EE)
                                                                      ▼
                                      CouchDB (obsidian.media.svc.cluster.local:5984)
```

## Environment

| Var               | Meaning                                                        |
| ----------------- | -------------------------------------------------------------- |
| `BOT_TOKEN`       | Telegram BotFather token (from k8s secret `telegram-bot`)      |
| `ALLOWED_USER_ID` | Numeric Telegram user id allowed to use the bot                |
| `OBSIDIAN_VAULT`  | Vault name exactly as opened in the app                        |
| `TZ`              | e.g. `Europe/Berlin` — so the CLI's "today" is correct         |
| `OBSIDIAN_BIN`    | Optional override for the CLI path (default `/opt/obsidian/obsidian-cli`) |

The bot service also sets `XDG_RUNTIME_DIR=/config/.XDG` so the CLI finds the
running app's socket (`.obsidian-cli.sock`).

## Categories → tags

| Button | Tag        |
| ------ | ---------- |
| Task   | `#p/task`  |
| Read   | `#p/read`  |
| Shop   | `#p/shop`  |
| Watch  | `#p/watch` |
| Idea   | `#p/idea`  |

## Build

CI (`.github/workflows/build.yml`) builds and pushes
`ghcr.io/jcing95/teledian:latest` and `:<sha>` on push to `main`.

Local: `npm install && npm run build` (produces `dist/index.js`).

Deployment lives in the `homelab-charts` repo (`charts/teledian`); secrets and
storage are provisioned from the `dotfiles` repo (nix-sops). See
`charts/teledian` and the one-time in-app Obsidian config steps.
