#!/bin/sh
# This allowlist limits Rival Shift's own calls. The Flatpak permission to use
# org.freedesktop.Flatpak is still powerful and is not scoped to this script.
set -eu
[ "$#" = 1 ] || exit 64
case "$1" in
  processes) set -- ps -u "$(/usr/bin/id -u)" -o pid=,comm= ;;
  native-open) set -- steam ;;
  native-shutdown) set -- steam -shutdown ;;
  native-launch) set -- steam -silent -applaunch 2767030 ;;
  flatpak-open) set -- flatpak run com.valvesoftware.Steam ;;
  flatpak-shutdown) set -- flatpak run com.valvesoftware.Steam -shutdown ;;
  flatpak-launch) set -- flatpak run com.valvesoftware.Steam -silent -applaunch 2767030 ;;
  *) exit 64 ;;
esac
exec /usr/bin/flatpak-spawn --host --directory=/ "$@" </dev/null
