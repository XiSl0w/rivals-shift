#!/bin/bash
set -euo pipefail
key=51D69DA06524DF1EDAC91B18374A68AD1C5AAED2
id=com.rivalshift.app
url=https://xisl0w.github.io/rivals-shift
# The publisher supplies the DPAPI-decrypted key via stdin in an offline container.
tr -d '[:space:]' | base64 -d | gpg --batch --import
gpg --batch --list-secret-keys "$key" >/dev/null
cd site
ostree gpg-sign --repo=repo "app/$id/x86_64/stable" "$key"
flatpak build-update-repo --title="Rival Shift" --default-branch=stable --gpg-sign="$key" repo
gpg --export "$key" > rivalshift.gpg
public=$(base64 -w0 rivalshift.gpg)
cat > rivalshift.flatpakrepo <<EOF
[Flatpak Repo]
Title=Rival Shift
Url=$url/repo/
Homepage=https://github.com/XiSl0w/rivals-shift
GPGKey=$public
EOF
cat > rivalshift.flatpakref <<EOF
[Flatpak Ref]
Name=$id
Title=Rival Shift
Branch=stable
IsRuntime=false
Url=$url/repo/
SuggestRemoteName=rivalshift
RuntimeRepo=https://dl.flathub.org/repo/flathub.flatpakrepo
GPGKey=$public
EOF
cat > index.html <<EOF
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rival Shift for Linux</title>
<style>body{max-width:42rem;margin:10vh auto;padding:1rem;background:#100e1a;color:#faf8ff;font:18px/1.6 system-ui}a{color:#c8adff}code{overflow-wrap:anywhere}</style>
<h1>Rival Shift for Linux</h1>
<p>Version $1 · x86-64 · Steam Deck Desktop Mode</p>
<p><a href="rivalshift.flatpakref">Install Rival Shift</a> or run</p>
<code>flatpak install --user $url/rivalshift.flatpakref</code>
<p>Rival Shift accesses Steam files and requests permission to run host commands to check processes and restart Steam.</p>
<p>Get updates with Discover or <code>flatpak update --user $id</code>.</p>
<a href="rivalshift.flatpakrepo">Flatpak repository</a> · <a href="https://github.com/XiSl0w/rivals-shift">GitHub</a>
</html>
EOF
# Include only static repository data. No keyring, build files, locks or caches.
tar --hard-dereference -czf /out/rivalshift-pages.tar.gz index.html rivalshift.* repo/config repo/objects repo/refs repo/summary* repo/summaries 2>/tmp/tar.log || { cat /tmp/tar.log; exit 1; }
cp rivalshift.flatpakref rivalshift.flatpakrepo /out/
