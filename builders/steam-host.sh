#!/bin/sh
# Match only the commands issued by electron/steam-linux.ts.
set -eu
command=$(basename "$0")
case "$command" in
  ps)
    [ "$#" = 4 ] && [ "$1" = -u ] && [ "$2" = "$(id -u)" ] &&
      [ "$3" = -o ] && [ "$4" = pid=,comm= ] || exit 64
    exec flatpak-spawn --host ps "$@"
    ;;
  flatpak)
    [ "$#" -ge 2 ] && [ "$1" = run ] && [ "$2" = com.valvesoftware.Steam ] || exit 64
    shift 2
    ;;
  steam) ;;
  *) exit 64 ;;
esac
case "$#" in
  0) ;;
  1) [ "$1" = -shutdown ] || exit 64 ;;
  3) [ "$1" = -silent ] && [ "$2" = -applaunch ] && [ "$3" = 2767030 ] || exit 64 ;;
  *) exit 64 ;;
esac
if [ "$command" = flatpak ]; then
  exec flatpak-spawn --host flatpak run com.valvesoftware.Steam "$@"
fi
exec flatpak-spawn --host steam "$@"
