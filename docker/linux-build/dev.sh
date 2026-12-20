#!/usr/bin/env bash
# Serves mead from inside the mead-linux-brew image, so its Linux backend can be
# driven from a browser on the host. See README.md for the docker run command.
# Run from the repo root.
set -euo pipefail

(cd frontend && npm ci --no-audit --no-fund)

# 0.0.0.0, so the port docker publishes reaches it.
WAILS_SERVER_HOST=0.0.0.0 exec dbus-run-session wails3 task serve
