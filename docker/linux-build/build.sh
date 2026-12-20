#!/usr/bin/env bash
# Builds mead for Linux inside the mead-linux-build image. Run from the repo
# root (the image's WORKDIR is /repo, where the README's docker run command
# mounts the source). The target architecture is the container's own, so a
# linux/arm64 container produces an arm64 binary and linux/amd64 an amd64 one.
set -euo pipefail

# A fresh install inside the container: a node_modules copied from macOS
# holds macOS-native binaries (esbuild, rollup) that cannot run on Linux.
(cd frontend && npm ci)

wails3 build

file build/bin/mead
