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
StartupWMClass=rival-shift
Terminal=false
EOF
cat > "$files/bin/rival-shift" <<'EOF'
#!/bin/sh
export PATH="/app/lib/rival-shift-host:$PATH"
exec /app/bin/zypak-wrapper /app/rival-shift/rival-shift "$@"
EOF
chmod 755 "$files/bin/rival-shift"
# Steam and the process table live outside the Flatpak PID namespace.
bridge="$files/lib/rival-shift-host"
mkdir -p "$bridge"
install -m755 builders/steam-host.sh "$bridge/steam"
ln -s steam "$bridge/flatpak"
ln -s steam "$bridge/ps"
flatpak build-finish "$app" --command=rival-shift \
  --share=network --share=ipc --socket=wayland --socket=fallback-x11 --device=dri \
  --talk-name=org.kde.StatusNotifierWatcher --talk-name=org.freedesktop.Flatpak \
  --filesystem='~/.steam' --filesystem='~/.local/share/Steam' \
  --filesystem='~/.var/app/com.valvesoftware.Steam' \
  --filesystem=xdg-run/discord-ipc-0
# In Docker, only the trusted project icon validator needs to run without nested namespaces.
if [[ ${3:-} == --repository ]]; then
  flatpak build-export --disable-sandbox "$output/repo" "$app" stable
  exit 0
fi
flatpak build-export "$tmp/repo" "$app" stable
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$tmp/repo" "$output/Rival-Shift-$version-linux-x86_64.flatpak" "$id" stable
