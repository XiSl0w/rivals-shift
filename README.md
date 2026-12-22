# Rival Shift

Rival Shift is an Electron account switcher for **Marvel Rivals** on Windows and x86-64 Linux, including Steam Deck Desktop Mode. It discovers remembered Steam accounts and links each one to a Rivals Data player profile.

## What it does

- Reads remembered accounts from Steam's `config/loginusers.vdf`.
- Saves a Marvel Rivals UID, exact in-game name, and private note for each Steam account.
- Loads public profiles through the Rivals Data SDK, the included browser extension, or RivalsVision.
- Opens RivalsVision in your browser from Account Details or Player Search. Enter a UID to go directly to the player's profile.
- Includes a Players tab for manual name/UID search and a persistent favorites watchlist with rank, score, level, presence, and last-seen status.
- Shows Rivals Data hero performance, hero proficiency, and match history alongside the profile overview.
- Checks live lobbies through either the SDK API or Rivals Data's Live Game tab, including teams, ratings, projected changes, records, and heroes.
- Runs in the system tray with account quick-switch actions and a customizable global shortcut that opens Live Game and checks the active player.
- Saves rank snapshots and presents rank gains/losses plus daily and weekly performance summaries.
- Can export and import password-protected `.rsbackup` files encrypted with AES-256-GCM.
- Can monitor linked profiles in the background and show a desktop notification when a new match is detected.
- Adjust app zoom in Settings or use Ctrl + Plus, Ctrl + Minus, and Ctrl + 0 to reset.
- Orders accounts by competitive rank by default, with rank-tier filtering and alternate sorting by favorites, win rate, level, recent use, or name.
- Provides a one-click Quick Launch action on every account card; it launches the current account or switches and launches another account immediately.
- Includes a cross-account hero intelligence dashboard.
- Create colored folders with icons. Choose **Custom** under Sort to drag accounts and folders into position, or drop an account on a folder to file it. Existing groups appear as folders. Folder styles and order stay on this device.
- Choose a preset and adjust its accent using the color picker or a hex code. Compact, Comfortable and Spacious change spacing independently of zoom.
- Open the megaphone in the title bar or **Settings → Changelog** for new features and past release notes.
- Supports favorites and a privacy mode that obscures names, UIDs and avatars.
- Shows a built-in changelog alongside automatic update status.
- On Windows, force-closes Marvel Rivals before switching Steam's remembered account, relaunching Steam, and optionally starting Marvel Rivals (Steam app `2767030`).
- On Windows, can skip the game launcher for launches started through Rival Shift.
- Can notify when Marvel Rivals is launched directly while launch-only features are enabled, and can start with Windows either as a visible window or in the system tray.
- On Windows, supports optional background auto-update checks through an electron-builder HTTPS release feed.
- Stores profile links in Electron's permanent user-data folder. It never asks for or stores Steam passwords.
- Offers optional Discord Rich Presence with live match tracking across tabs and automatic reconnection.
- Opens Steam's login form from the app so another remembered account can be added quickly.
- Shows Steam profile avatars with a local initials fallback when an avatar cannot be loaded.
- Includes an expandable navigation sidebar.

## Linux and Steam Deck (preview)

1. On Steam Deck, switch to Desktop Mode. Open Steam, sign in to each account with **Remember me**, and close Marvel Rivals.
2. Download the x86-64 AppImage. In Dolphin, open **Properties → Permissions**, allow execution and open the file directly outside Steam. On Debian or Ubuntu you can instead install the amd64 package with `sudo apt install ./Rival-Shift-0.9.56-linux-amd64.deb`.
3. Launch Rival Shift as your normal user. Select a saved account and choose whether to start Marvel Rivals. Rival Shift asks Steam to exit, backs up `config/loginusers.vdf` as `loginusers.vdf_last`, updates the selection, and restarts Steam. Complete any sign-in prompts in Steam.

Native and Flatpak Steam are supported. If both are installed, open the desired client first. The app needs the corresponding `steam` or `flatpak` command and `ps`. Game launch uses Steam's existing compatibility settings. Account switching restarts Steam, so use Desktop Mode outside the Steam library. Gaming Mode is unsupported.

For AppImage and Debian builds, install updates manually by replacing the AppImage or installing the newer Debian package. Launcher skipping, automatic game closure and sign-in startup settings are Windows-only. Tray icons and global shortcuts depend on desktop support.

### Flatpak on Linux and Steam Deck

In Desktop Mode, open the [signed install file](https://xisl0w.github.io/rivals-shift/rivalshift.flatpakref) in Discover or run

```sh
flatpak install --user https://xisl0w.github.io/rivals-shift/rivalshift.flatpakref
flatpak run com.rivalshift.app
flatpak update --user com.rivalshift.app
```

Discover can also install updates from this feed. To switch from the standalone preview, export a backup, uninstall the old bundle without deleting data, then install from the feed. Flatpak settings are separate from AppImage and Debian installs.

The package limits direct Steam file access to configuration directories and requests read/write access to those directories and permission to run commands outside the sandbox through `org.freedesktop.Flatpak`. Rival Shift uses host commands to check running processes and start or stop Steam. This permission allows arbitrary host commands, so only install a bundle you trust.

If your desktop launcher cannot find Rival Shift after updating, sign out and back in to refresh the desktop's Flatpak application paths. Run `flatpak run com.rivalshift.app` to start directly. If the software catalog is stale, run `flatpak update --user --appstream` and search again.

To build from source on x86-64 Linux, install Flatpak, AppStream with the compose addon, and desktop-file-utils. Configure Flathub and run these commands from the repository.

```sh
flatpak install --user flathub org.electronjs.Electron2.BaseApp//25.08
pnpm install --frozen-lockfile
pnpm dist:flatpak
```

The bundle is written to `release/linux/`.

## Windows installation and sharing

Run `release/Rival Shift Setup 0.9.56.exe`. The borderless custom bootstrapper contains the desktop application and its browser-extension files; recipients do not need the source tree or `node_modules`.

For public distribution, share the setup executable together with the project license and third-party notices, publish a SHA-256 checksum, and use a trusted Windows code-signing certificate so SmartScreen can identify the publisher. Keep the source-code offer/repository available as required by GPL-3.0.

## Development

Use Node.js 24 and the pnpm version in package.json. On x86-64 Linux, run `pnpm install --frozen-lockfile` and `pnpm dist:linux` to build AppImage and Debian packages under `release/`. Run `pnpm build` before `pnpm test` on either platform.

```powershell
pnpm install
pnpm dev
```

Public releases contain binaries and updater metadata only. The application source remains local. Use the scripts in `builders/`; new release tags target the repository's public `main` branch by default.

```powershell
.\builders\build-installer.cmd
.\builders\release-latest.cmd
# Or run both steps:
.\builders\build-and-release.cmd
```

The release script validates and uploads `latest.yml`, the raw `Rival-Shift-Payload` installer, its `.blockmap`, the custom first-install setup executable, and a generated SHA-256 manifest. It warns about uncommitted local source without uploading it; pass `-RequireClean` when a pristine worktree is mandatory. See `builders/README.md` for dry-run, release-note, draft, and prerelease options.

Before publishing a later version, update the version in `package.json`, `extension/manifest.json`, `electron/rivals-bridge.ts`, and the newest entry in `src/releases.json`, then tag that exact version. For signed releases, add `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD` as GitHub Actions repository secrets.

Build and verify:

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm dist
```

The Rivals Data SDK used by the desktop process is vendored under `vendor/rivalsdata-player-sdk`, so builds do not depend on a developer-specific absolute path. `pnpm test:live` performs a real API smoke test with UID `680173547` through Electron's Chromium networking stack.

## Steam switching safety

Before each switch, Rival Shift force-closes Marvel Rivals and its launcher, closes Steam, saves `loginusers.vdf_last`, updates the `MostRecent` and `AutoLogin` markers, preserves every other account's remembered-login flag, disables Steam's startup account chooser, then writes `HKCU\Software\Valve\Steam\AutoLoginUser` and `RememberPassword`. If the file or registry update fails, the VDF backup is restored.

## Rivals Data connection modes

Choose the connection in Settings:

- **SDK API** sends Rivals Data JSON requests directly through Electron, including `POST /live` for live lobbies, and does not require the browser extension or a local proxy.
- **Browser extension** opens Rivals Data player pages in a background browser tab as an alternate browser-backed profile and Live Game connection.
- **RivalsVision** is the default starting in 0.9.52. Existing installs switch once on upgrade. You can change the connection in Settings. RivalsVision provides profiles, UID search, favorites, and live lobby data. Quick Access and **Start live search** query RivalsVision for the active Steam account’s linked UID and fill the native dashboard with the roster, party groups, per-player match history, and draft advice. The search rechecks after five seconds while waiting for a match and after 15 seconds while player names are hidden. Provider retry delays can increase either interval. **Import snapshot** loads a saved lobby for review. Name search, Top Sniper, and post-match status checks use Rivals Data.

### Browser extension

The Manifest V3 extension supports these Chromium-based browsers:

| Browser | Extensions page |
| --- | --- |
| Google Chrome | `chrome://extensions` |
| Microsoft Edge | `edge://extensions` |
| Opera | `opera://extensions` |
| Brave | `brave://extensions` |
| Vivaldi | `vivaldi://extensions` |

Open the extensions page for your browser, enable Developer mode, choose **Load unpacked**, and select the folder shown in Rival Shift's Settings tab. For the first upgrade to paired mode, remove the old extension and load the new `paired-extension` folder from **Settings → Browser extension → Show folder**. This is only needed for Browser extension mode. Keep the entire folder private. The app and service worker use an installation-specific key to authenticate requests and responses on loopback. Other software running under the same OS account may still be able to read this key. To revoke it, quit Rival Shift, delete the generated folder, restart, and reload the new extension.

The Steam-library refresh button loads every linked profile using the selected connection. In extension mode, a profile's **Refresh stats** action opens its Rivals Data page, uses its update control, and imports the resulting data. Rank and hero images are copied into the saved snapshot so they continue to render after the browser tab closes.

## Local profile encryption

Export a password-protected backup before enabling **Settings → Privacy mode → Encrypt local profiles**. This optional setting protects the main profile file with your OS account's key store. It does not encrypt Steam's own files, the paired extension, caches or existing exports. Linux needs a supported unlocked keyring. If the keyring is unavailable the app refuses to overwrite encrypted data. Turn encryption off before downgrading or use a portable backup to migrate to another account.

## Performance

Automatic Gaming Mode is on by default in Settings → Performance. While the game or its launcher is detected it pauses scheduled profile and favorite refreshes, turns off the current account glow animation, and checks Discord's background match status once a minute instead of every 30 seconds. Manual refreshes and live searches remain available. When minimized or hidden, Rival Shift pauses animations, player auto-search and Top Sniper scans until you return.

Open App diagnostics to sample Rival Shift's CPU and memory across its processes every two seconds. Sampling stops when you close the panel, leave Settings or hide the window. These readings describe Rival Shift, not game FPS. Shared pages can count toward more than one process.

## Discord Rich Presence

Rich Presence is enabled by default and requires the Discord desktop app. Settings lets you disable it, hide the account count or replace the automatic second line with your own text. Privacy mode hides player details, custom text and match information. Account count visibility is separate.

When Marvel Rivals is running, Rival Shift checks the linked Steam session for matches using RivalsVision or the Rivals Data API. Browser extension users start searches manually to avoid opening extra tabs. Live status follows you across tabs. Match time uses the provider's start time or elapsed time when available and otherwise starts at detection.

## License and attribution

This project is licensed under GPL-3.0-only because its Steam switching flow is adapted from [TCNOco/TcNo-Acc-Switcher](https://github.com/TCNOco/TcNo-Acc-Switcher), also GPL-3.0. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

Steam, Marvel Rivals, Marvel, NetEase, Rivals Data, and their marks belong to their respective owners. This project is not affiliated with or endorsed by Valve, Marvel, NetEase, or Rivals Data.
