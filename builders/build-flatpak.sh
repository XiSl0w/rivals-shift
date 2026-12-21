#!/usr/bin/env bash
# Package electron-builder's Linux output without running the app on the host.
set -euo pipefail
cd "$(dirname "$0")/.."
id=com.rivalshift.app
branch=25.08
version=$(node -p "require('./package.json').version")
source_dir=$(realpath "$1")
output=$(realpath -m "$2")
[[ $(uname -m) == x86_64 && -x "$source_dir/rival-shift" ]]
base=$(flatpak info --show-location "org.electronjs.Electron2.BaseApp//$branch")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
app="$tmp/app"
files="$app/files"
mkdir -p "$files" "$output"
cp -a "$base/files/." "$files/"
cp -a "$source_dir" "$files/rival-shift"
cat > "$app/metadata" <<EOF
[Application]
name=$id
runtime=org.freedesktop.Platform/x86_64/$branch
sdk=org.freedesktop.Sdk/x86_64/$branch
EOF
install -Dm644 build/icon.png "$files/share/icons/hicolor/512x512/apps/$id.png"
mkdir -p "$files/share/applications"
cat > "$files/share/applications/$id.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Rival Shift
Comment=Manage Steam accounts for Marvel Rivals
Exec=rival-shift
Icon=$id
Categories=Utility;
Keywords=RivalShift;Rivals;Marvel Rivals;Steam;Accounts;
StartupWMClass=rival-shift
Terminal=false
EOF
desktop-file-validate "$files/share/applications/$id.desktop"
mkdir -p "$files/share/metainfo"
cat > "$files/share/metainfo/$id.metainfo.xml" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>$id</id>
  <name>Rival Shift</name>
  <summary>Manage Steam accounts for Marvel Rivals</summary>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>GPL-3.0-only</project_license>
  <launchable type="desktop-id">$id.desktop</launchable>
  <description>
    <p>View Marvel Rivals player profiles, review match history and switch between saved Steam accounts in Desktop Mode.</p>
    <p>Rival Shift uses host commands to check running processes and restart Steam when switching accounts.</p>
  </description>
  <url type="homepage">https://github.com/XiSl0w/rivals-shift</url>
  <releases><release version="$version" date="$(date -u +%F)"/></releases>
  <content_rating type="oars-1.1"/>
</component>
EOF
appstreamcli compose --no-net --prefix=/ --origin="$id" --components="$id" \
  --result-root="$files" --data-dir="$files/share/app-info/xmls" \
  --icons-dir="$files/share/app-info/icons/flatpak" "$files"
test -s "$files/share/app-info/xmls/$id.xml.gz"
cat > "$files/bin/rival-shift" <<'EOF'
#!/bin/sh
if [ -n "${WAYLAND_DISPLAY:-}" ] || [ "${XDG_SESSION_TYPE:-}" = wayland ]; then
  set -- --disable-features=Vulkan "$@"
fi
exec /app/bin/zypak-wrapper /app/rival-shift/rival-shift "$@"
EOF
chmod 755 "$files/bin/rival-shift"
# Never shadow ps, steam or flatpak for Electron or its child processes.
install -m755 builders/steam-host.sh "$files/bin/rival-shift-steam"
# Atomic login updates require write access to the containing config directory.
# Include standard Steam symlinks and their usual targets for Deck and Debian.
flatpak build-finish "$app" --command=rival-shift \
  --share=network --share=ipc --socket=wayland --socket=fallback-x11 --device=dri \
  --talk-name=org.kde.StatusNotifierWatcher --talk-name=org.freedesktop.Flatpak \
  --filesystem='~/.steam/steam/config' --filesystem='~/.steam/root/config' \
  --filesystem='~/.steam/debian-installation/config' --filesystem='~/.local/share/Steam/config' \
  --filesystem='~/.var/app/com.valvesoftware.Steam/.local/share/Steam/config' \
  --filesystem='~/.var/app/com.valvesoftware.Steam/.steam/steam/config' \
  --filesystem=xdg-run/discord-ipc-0
# In Docker, only the trusted project icon validator needs to run without nested namespaces.
if [[ ${3:-} == --repository ]]; then
  flatpak build-export --disable-sandbox "$output/repo" "$app" stable
  exit 0
fi
flatpak build-export "$tmp/repo" "$app" stable
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$tmp/repo" "$output/Rival-Shift-$version-linux-x86_64.flatpak" "$id" stable
