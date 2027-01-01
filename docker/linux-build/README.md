# Linux build environment

Builds and smoke-tests mead for Linux without a Linux machine. Part of
[#105](https://github.com/DaKiLloTh/mead/issues/105), following
[docs/cross-platform-architecture.md](../../docs/cross-platform-architecture.md).

A Wails Linux build is cgo against the real GTK 4 and WebKitGTK 6 C libraries,
so it has to run on Linux. It cannot be cross-compiled from macOS. This image
provides that as a container instead of a VM.

Contents: Ubuntu 24.04, `build-essential`, `pkg-config`, `libgtk-4-dev`,
`libwebkitgtk-6.0-dev`, Go, Node 24 and the Wails CLI (the same version
`.github/actions/wails-cli/action.yml` pins). `xvfb`, `fluxbox` and ImageMagick are
included so the built binary can be started and screenshotted headlessly.

## Build the image

Native on Apple Silicon, no emulation:

```sh
docker build --platform linux/arm64 -t mead-linux-build:arm64 -f docker/linux-build/Dockerfile .
```

amd64, the architecture of GitHub Actions' `ubuntu-latest` runners (runs
under QEMU on an Apple Silicon Mac, so it is slower):

```sh
docker build --platform linux/amd64 -t mead-linux-build:amd64 -f docker/linux-build/Dockerfile .
```

## Build mead

Use a copy of the repo, not your working tree. `build.sh` runs `npm ci` and
`wails3 build` inside the container, and a bind mount would write
Linux `node_modules` binaries and regenerated bindings into your macOS
checkout.

```sh
rsync -a --exclude .git --exclude frontend/node_modules --exclude frontend/bindings \
  --exclude frontend/dist --exclude build/bin ./ /tmp/mead-linux-src/

docker run --rm --platform linux/arm64 -v /tmp/mead-linux-src:/repo \
  mead-linux-build:arm64 bash docker/linux-build/build.sh
```

The binary is `/tmp/mead-linux-src/build/bin/mead`. `file` on it should say
`ELF 64-bit LSB executable`, not `Mach-O`.

Use `--platform linux/amd64` and the `:amd64` tag for an x86-64 binary.

## Check that it starts

```sh
docker run --rm -e WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 \
  --platform linux/arm64 -v /tmp/mead-linux-src:/repo \
  mead-linux-build:arm64 bash docker/linux-build/check-boot.sh
```

WebKitGTK runs web pages in a sandbox that an ordinary container can't create,
and mead exits at once without that variable. Only set it in a container.

This starts Xvfb and fluxbox, launches the binary, confirms it is still
running after 6 seconds and saves `build/bin/screenshot.png`. The script
exits non-zero if mead exited early.

## Use it with a real Homebrew

`Dockerfile.brew` adds Homebrew and a normal user to the image, so mead has
packages to manage. Build it on top of the image above:

```sh
docker build --platform linux/arm64 --build-arg BASE=mead-linux-build:arm64 \
  -t mead-linux-brew:arm64 -f docker/linux-build/Dockerfile.brew .
```

Then run mead in it, again on a copy of the repo:

```sh
docker run -d --name mead-linux -p 127.0.0.1:34116:8080 -e LANG=en_GB.UTF-8 \
  -v /tmp/mead-linux-src:/repo mead-linux-brew:arm64 bash docker/linux-build/dev.sh
docker exec mead-linux brew install jq
```

Open http://localhost:34116 in a browser. The page is served by the Linux
backend, so everything it does happens inside the container.

The container has no systemd, so starting a service fails there.

## Use it on a real desktop

`Dockerfile.desktop` adds XFCE and systemd to the Homebrew image, so services,
the file manager and the native window can be tried by hand. Build it, then
copy a Linux build of mead in and start it:

```sh
docker build --platform linux/arm64 -t mead-linux-desktop:arm64 \
  -f docker/linux-build/Dockerfile.desktop .
docker run -d --name mead-desktop --privileged --cgroupns=host \
  -v /sys/fs/cgroup:/sys/fs/cgroup:rw --tmpfs /run --tmpfs /run/lock \
  -p 127.0.0.1:6080:6080 mead-linux-desktop:arm64
docker cp build/bin/mead mead-desktop:/home/dev/mead
docker exec -u dev -e XDG_RUNTIME_DIR=/run/user/1000 mead-desktop \
  systemd-run --user --unit mead /home/dev/mead
```

Open http://localhost:6080 and press Connect. `--privileged` is there for
systemd, so only run images you built yourself this way.

## Clean up

```sh
docker rm -f mead-desktop
docker rmi mead-linux-desktop:arm64 mead-linux-brew:arm64 mead-linux-build:arm64 mead-linux-build:amd64
docker builder prune
```
