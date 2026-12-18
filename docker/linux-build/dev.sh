#!/usr/bin/env bash
# Runs `wails dev` inside the mead-linux-brew image, so mead's Linux backend
# can be driven from a browser on the host. See README.md for the docker run
# command. Run from the repo root.
set -euo pipefail

mkdir -p frontend/dist
touch frontend/dist/.placeholder

Xvfb :99 -screen 0 1280x900x24 >/dev/null 2>&1 &
sleep 1
export DISPLAY=:99
fluxbox >/dev/null 2>&1 &

wails generate module
(cd frontend && npm ci --no-audit --no-fund)

# 0.0.0.0, so the port docker publishes reaches it.
exec dbus-run-session wails dev -tags webkit2_41 -devserver 0.0.0.0:34115
