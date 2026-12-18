#!/usr/bin/env bash
# Runs as dev's systemd user service. Open http://localhost:6080 to see it.
set -euo pipefail
export DISPLAY=:1 XDG_CURRENT_DESKTOP=XFCE
export PATH="$PATH:/home/linuxbrew/.linuxbrew/bin:/home/linuxbrew/.linuxbrew/sbin"
rm -f /tmp/.X1-lock
Xvfb :1 -screen 0 1600x1000x24 &
sleep 1
systemctl --user import-environment DISPLAY XDG_CURRENT_DESKTOP PATH
x11vnc -display :1 -forever -shared -nopw -quiet -rfbport 5900 &
websockify --web /usr/share/novnc 6080 localhost:5900 &
exec dbus-launch --exit-with-session startxfce4
