import { profileCipher, confirmProtection } from './profile-protection';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain as electronIpc, Menu, nativeImage, Notification, protocol, session, shell, Tray } from 'electron';
import { pathToFileURL } from 'node:url';
import { requireTrustedFrame, validateAction } from './ipc-security';
import { autoUpdater } from 'electron-updater';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { GameMonitor } from './game-monitor';
import { createGameProbe, isMarvelRivalsRunning, launchMarvelRivals, listSteamAccounts, openSteamLogin, switchSteamAccount } from './steam';
import { ProfileStore } from './store';
import { DiscordPresence } from './discord';
import { getLauncherSkipStatus, setLauncherSkip } from './launcher-skip';
import { prepareExtension } from './bridge-security';
import { RivalsDataBridge, mergeRivalsDataSnapshot } from './rivals-bridge';
import { buildPlayerProfileUrl, type PlayerProfileSource } from './data-sources';
import { RivalsDataApi } from './rivals-data-api';
import { RivalsVisionApi } from './rivalsvision-api';
import { RivalsVisionLiveBrowser } from './rivalsvision-live-browser';
import { decryptProfileBackup, encryptProfileBackup } from './backup';
import { RivalsAssetCache } from './rivals-asset-cache';
import type { AppPreferences, AppPrompt, AppUpdateStatus, DiscordLivePresence, MatchSummary, RivalProfile, RivalsDataMode, TrackedPlayer } from './types';

const DISCORD_INVITE_URL = 'https://discord.gg/dae6UVsgJM';

let mainWindow: BrowserWindow | null = null;
const rendererUrl = app.isPackaged
  ? pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href
  : 'http://127.0.0.1:5173/';

// Every privileged handler goes through the same main-frame boundary.
const ipcMain = {
  handle(channel: string, action: Parameters<typeof electronIpc.handle>[1]) {
    electronIpc.handle(channel, (event, ...args) => {
      requireTrustedFrame(event, mainWindow?.webContents, rendererUrl);
      validateAction(channel, args[0]);
      return action(event, ...args);
    });
  },
};
let store: ProfileStore;
let discord: DiscordPresence;
let rivalsDataBridge: RivalsDataBridge;
let rivalsDataApi: RivalsDataApi;
const rivalsVisionLiveBrowser = new RivalsVisionLiveBrowser();
let rivalsVisionLiveRequest = 0;
let tray: Tray | null = null;
let monitoringTimer: NodeJS.Timeout | null = null;
let gameMonitor: GameMonitor | undefined;
let updateTimer: NodeJS.Timeout | null = null;
let managedLaunchPendingUntil = 0;
let quitting = false;
let closePromptOpen = false;
let duplicatePromptOpen = false;
let pendingAppPrompt: AppPrompt | null = null;
let appPromptSequence = 0;
let registeredQuickShortcut = '';
let updateStatus: AppUpdateStatus = { enabled: true, configured: false, state: 'unconfigured', currentVersion: app.getVersion(), message: 'The update source has not been configured yet.' };
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const startedInTray = process.argv.includes('--startup-tray');

protocol.registerSchemesAsPrivileged([{ scheme: 'rivals-asset', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }]);

if (!hasSingleInstanceLock) app.quit();

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.show();
  mainWindow?.focus();
  mainWindow?.moveTop();
}

function triggerQuickAccess() {
  showMainWindow();
  if (!mainWindow) return;
  const send = () => mainWindow?.webContents.send('quick-access:trigger');
  if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', send);
  else send();
}

function publishUpdateStatus(next: AppUpdateStatus) {
  updateStatus = next;
  mainWindow?.webContents.send('updates:status-changed', next);
}

function showAppPrompt(type: AppPrompt['type']) {
  showMainWindow();
  if (!mainWindow) return;
  const prompt: AppPrompt = { id: `${Date.now()}-${++appPromptSequence}`, type };
  pendingAppPrompt = prompt;
  const send = () => mainWindow?.webContents.send('app-prompt:show', prompt);
  if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', send);
  else send();
}

async function handleWindowClose() {
  if (!mainWindow || closePromptOpen) return;
  if (pendingAppPrompt?.type === 'duplicate') { showMainWindow(); return; }
  const preferences = await store.preferences();
  if (preferences.closeAction === 'tray') { mainWindow.hide(); return; }
  if (preferences.closeAction === 'quit') { quitting = true; app.quit(); return; }

  closePromptOpen = true;
  showAppPrompt('close');
}

async function handleSecondInstance() {
  if (duplicatePromptOpen) { showMainWindow(); return; }
  duplicatePromptOpen = true;
  closePromptOpen = false;
  showAppPrompt('duplicate');
}

function createWindow(show = true) {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 600,
    show,
    backgroundColor: '#08090d',
    frame: false,
    resizable: true,
    minimizable: true,
    maximizable: true,
    thickFrame: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  const contents = mainWindow.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => { if (url !== rendererUrl) event.preventDefault(); });
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  mainWindow.setMenuBarVisibility(false);
  const publishMaximized = () => mainWindow?.webContents.send('window:maximized-changed', Boolean(mainWindow?.isMaximized()));
  mainWindow.on('maximize', publishMaximized);
  mainWindow.on('unmaximize', publishMaximized);
  mainWindow.on('close', (event) => {
    if (!quitting) { event.preventDefault(); void handleWindowClose(); }
  });
  if (!app.isPackaged) mainWindow.loadURL('http://127.0.0.1:5173');
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function applyStartupMode(mode: AppPreferences['startupMode']) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  app.setLoginItemSettings({
    openAtLogin: mode !== 'off',
    path: process.execPath,
    args: mode === 'tray' ? ['--startup-tray'] : [],
  });
}

if (hasSingleInstanceLock) app.on('second-instance', () => { void handleSecondInstance(); });

if (hasSingleInstanceLock) app.whenReady().then(async () => {
  const rivalsAssetCache = new RivalsAssetCache(path.join(app.getPath('userData'), 'rivals-assets'));
  protocol.handle('rivals-asset', (request) => rivalsAssetCache.handle(request.url));
  store = new ProfileStore(app.getPath('userData'), profileCipher());
  try { await store.migrateRivalsVision(); }
  catch {
    dialog.showErrorBox('Could not open Rival Shift profiles',
      'Your profile file was preserved. Check your keyring and file access, then reopen Rival Shift.\n' + store.path());
    app.quit();
    return;
  }
  ipcMain.handle('rivalsvision:take-notice', async (event) => {
    const window = mainWindow;
    if (!window || window.webContents !== event.sender) return false;
    if (!window.isVisible()) await new Promise<void>((resolve) => window.once('show', () => resolve()));
    return store.takeRivalsVisionNotice();
  });
  const existingLauncherSkip = await getLauncherSkipStatus();
  const existingPreferences = await store.preferences();
  const updateConfigPath = path.join(process.resourcesPath, 'app-update.yml');
  const updatesConfigured = process.platform === 'win32' && app.isPackaged && existsSync(updateConfigPath);
  let updaterEnabled = existingPreferences.autoUpdates;
  let updateCancellation: { cancel(): void } | null = null;
  let notifiedUpdateVersion = '';
  const updaterStatus = (state: AppUpdateStatus['state'], message: string, extra: Partial<AppUpdateStatus> = {}): AppUpdateStatus => ({
    enabled: updaterEnabled,
    configured: updatesConfigured,
    state,
    currentVersion: app.getVersion(),
    ...extra,
    message,
  });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => { if (updaterEnabled) publishUpdateStatus(updaterStatus('available', `Rival Shift ${info.version} is available and downloading.`, { availableVersion: info.version })); });
  autoUpdater.on('download-progress', (progress) => { if (updaterEnabled) publishUpdateStatus(updaterStatus('downloading', `Downloading Rival Shift ${updateStatus.availableVersion ?? ''}…`, { availableVersion: updateStatus.availableVersion, progress: Math.max(0, Math.min(100, progress.percent)) })); });
  autoUpdater.on('update-not-available', () => { if (updaterEnabled) publishUpdateStatus(updaterStatus('not-available', 'You are running the latest available version.')); });
  autoUpdater.on('update-downloaded', (info) => {
    updateCancellation = null;
    if (!updaterEnabled) return;
    publishUpdateStatus(updaterStatus('downloaded', `Rival Shift ${info.version} is ready to install.`, { availableVersion: info.version, progress: 100 }));
    if (Notification.isSupported() && notifiedUpdateVersion !== info.version) {
      notifiedUpdateVersion = info.version;
      const notification = new Notification({ title: 'Update ready to install', body: `Rival Shift ${info.version} has finished downloading. Open Rival Shift to install it.` });
      notification.on('click', showMainWindow);
      notification.show();
    }
  });
  autoUpdater.on('error', (error) => { updateCancellation = null; if (updaterEnabled) publishUpdateStatus(updaterStatus('error', error.message || 'The update check failed.')); });
  const checkForUpdates = async () => {
    const preferences = await store.preferences();
    if (!preferences.autoUpdates) {
      const status = updaterStatus('disabled', 'Automatic updates are turned off.', { enabled: false });
      publishUpdateStatus(status);
      return status;
    }
    if (!updatesConfigured) {
      const status = updaterStatus('unconfigured', 'Add a release feed URL when building Rival Shift to activate updates.');
      publishUpdateStatus(status);
      return status;
    }
    if (['checking', 'available', 'downloading', 'downloaded'].includes(updateStatus.state)) return updateStatus;
    publishUpdateStatus(updaterStatus('checking', 'Checking the release feed for a newer version.'));
    const deadline = AbortSignal.timeout(30_000);
    try {
      const check = autoUpdater.checkForUpdates();
      // The updater emits download errors separately. Always observe the promise,
      // even if the metadata request completes after our deadline.
      void check.then((result) => result?.downloadPromise).catch(() => undefined);
      const result = await settleWithSignal(check, deadline);
      updateCancellation = result?.cancellationToken ?? null;
    } catch (error) {
      if (deadline.aborted) {
        // Release the updater's cached in-flight request so Check now can retry.
        void autoUpdater.netSession.closeAllConnections().catch(() => undefined);
      }
      if (updaterEnabled && updateStatus.state === 'checking') {
        const message = deadline.aborted ? 'Update check timed out. Select Check now to retry.'
          : error instanceof Error ? error.message : 'The update check failed.';
        publishUpdateStatus(updaterStatus('error', message));
      }
    }
    return updateStatus;
  };
  const configureUpdates = async (preferences: AppPreferences, checkNow = false) => {
    updaterEnabled = preferences.autoUpdates;
    autoUpdater.autoInstallOnAppQuit = preferences.autoUpdates;
    if (updateTimer) clearInterval(updateTimer);
    updateTimer = null;
    if (!preferences.autoUpdates) {
      updateCancellation?.cancel();
      updateCancellation = null;
      publishUpdateStatus(updaterStatus('disabled', 'Automatic updates are turned off.', { enabled: false }));
      return;
    }
    if (!updatesConfigured) {
      publishUpdateStatus(updaterStatus('unconfigured', 'Add a release feed URL when building Rival Shift to activate updates.'));
      return;
    }
    publishUpdateStatus(updaterStatus('idle', 'Automatic updates are on. Rival Shift checks silently in the background.'));
    updateTimer = setInterval(() => { void checkForUpdates(); }, 6 * 60 * 60_000);
    if (checkNow) void checkForUpdates();
  };
  if (existingLauncherSkip.enabled && !existingPreferences.skipLauncher) {
    await store.savePreferences({ ...existingPreferences, skipLauncher: true });
  }
  const extensionSource = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'extension')
    : path.join(app.getAppPath(), 'extension');
  const extensionPath = path.join(app.getPath('userData'), 'paired-extension');
  const key = await prepareExtension(extensionSource, extensionPath).catch(error => {
    console.error('Could not prepare paired extension:', error);
    return undefined;
  });
  rivalsDataBridge = new RivalsDataBridge(extensionPath, undefined, key);
  if (!key) {
    rivalsDataBridge.markUnavailable('Could not prepare the paired extension. Check folder permissions or remove the paired-extension folder and restart.');
  } else {
    void rivalsDataBridge.start().catch(error => {
      console.error('Could not start Rivals Data extension bridge:', error);
      rivalsDataBridge.markUnavailable('Could not open the local extension port. Close other copies of Rival Shift and restart.');
    });
  }
  const dataSession = session.fromPartition('persist:rival-shift-rivals-data-api');
  dataSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  dataSession.setPermissionCheckHandler(() => false);
  rivalsDataApi = new RivalsDataApi(dataSession);
  const rivalsVisionSession = session.fromPartition('rival-shift-rivalsvision');
  const rivalsVisionApi = new RivalsVisionApi((input, init) => rivalsVisionSession.fetch(input, init));
  discord = new DiscordPresence((status) => mainWindow?.webContents.send('discord:status-changed', status));
  const performSwitch = async (steamId64: string, launchGame = true) => {
    const preferences = await store.preferences();
    const launcherSkip = process.platform === 'win32' && launchGame && preferences.skipLauncher;
    if (launchGame) managedLaunchPendingUntil = Date.now() + 120_000;
    const prepareLaunch = launchGame && launcherSkip ? async () => { await setLauncherSkip(true); } : undefined;
    return switchSteamAccount(steamId64, launchGame, undefined, launcherSkip, prepareLaunch);
  };
  const launchCurrentGame = async () => {
    if (await isMarvelRivalsRunning()) return;
    const preferences = await store.preferences();
    const launcherSkip = process.platform === 'win32' && preferences.skipLauncher;
    managedLaunchPendingUntil = Date.now() + 120_000;
    if (launcherSkip) await setLauncherSkip(true);
    await launchMarvelRivals(launcherSkip);
  };
  const rebuildTray = async () => {
    if (!tray) return;
    const [steam, profiles] = await Promise.all([listSteamAccounts(), store.profiles()]);
    const accountItems = steam.accounts.map((account) => ({
      label: `${account.currentSession ? '● ' : ''}${profiles[account.steamId64]?.inGameName || account.personaName || account.accountName}`,
      enabled: !account.currentSession,
      click: () => {
        void performSwitch(account.steamId64, true).then(rebuildTray).catch(error => {
          dialog.showErrorBox('Steam account switch failed', error instanceof Error ? error.message : String(error));
        });
      },
    }));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Rival Shift', click: showMainWindow },
      { type: 'separator' },
      ...accountItems,
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } },
    ]));
  };
  const registerQuickShortcut = async (preferences?: AppPreferences) => {
    if (registeredQuickShortcut) globalShortcut.unregister(registeredQuickShortcut);
    registeredQuickShortcut = '';
    const current = preferences ?? await store.preferences();
    if (!current.quickSwitchShortcut) return;
    const shortcut = current.quickAccessShortcut.trim();
    if (!shortcut) throw new Error('Choose a keyboard shortcut before enabling quick access.');
    if (!globalShortcut.register(shortcut, triggerQuickAccess)) throw new Error(`${shortcut} is already used by another app.`);
    registeredQuickShortcut = shortcut;
  };
  const newestMatchKey = (match?: MatchSummary) => match ? match.matchId || `${match.playedAt || match.timeAgo}|${match.hero}|${match.score}|${match.result}` : '';
  const syncWithNotification = async (steamId64: string) => {
    const before = await store.get(steamId64);
    const beforeMatch = newestMatchKey(before?.stats?.matchHistory?.[0]);
    const saved = await syncProfile(steamId64);
    const preferences = await store.preferences();
    const nextMatch = saved.stats?.matchHistory?.[0];
    // An empty cache is a baseline sync, not a newly completed match.
    if (preferences.matchNotifications && before?.stats?.source === saved.stats?.source && beforeMatch && nextMatch && newestMatchKey(nextMatch) !== beforeMatch) {
      new Notification({ title: `${saved.inGameName || 'Marvel Rivals'} match finished`, body: `${nextMatch.result?.toUpperCase() || 'MATCH'} · ${nextMatch.hero || nextMatch.mode}${nextMatch.kda != null ? ` · ${nextMatch.kda} KDA` : ''}` }).show();
    }
    return saved;
  };
  let monitoringBusy = false;
  const configureMonitoring = async (preferences?: AppPreferences) => {
    if (monitoringTimer) clearInterval(monitoringTimer);
    monitoringTimer = null;
    const current = preferences ?? await store.preferences();
    if (current.backgroundMonitoring) {
      const timer = setInterval(async () => {
        const paused = () => timer !== monitoringTimer || (current.gamingMode && gameMonitor?.running);
        if (monitoringBusy || paused()) return;
        if (current.rivalsDataMode === 'extension' && !rivalsDataBridge.status().connected) return;
        monitoringBusy = true;
        try {
          for (const profile of Object.values(await store.profiles())) {
            if (paused()) break;
            if (profile.uid.trim() || profile.inGameName.trim()) await syncWithNotification(profile.steamId64).catch(() => undefined);
          }
        } catch (error) { console.error('Background refresh failed:', error); }
        finally { monitoringBusy = false; }
      }, 10 * 60_000);
      monitoringTimer = timer;
    }
  };
  const showDirectLaunchReminder = async () => {
    const preferences = await store.preferences();
    if (!preferences.directLaunchReminder) return;
    if (!preferences.skipLauncher) return;
    const message = 'Skip Launcher only applies when Marvel Rivals is launched through Rival Shift.';
    mainWindow?.webContents.send('game-launch:reminder', message);
    if (Notification.isSupported()) {
      const notification = new Notification({ title: 'Launch through Rival Shift', body: message });
      notification.on('click', showMainWindow);
      notification.show();
    }
  };
  gameMonitor = new GameMonitor(createGameProbe(), (running, initial) => {
    mainWindow?.webContents.send('game:changed', running);
    if (process.platform !== 'win32' || initial || !running) return;
    if (Date.now() <= managedLaunchPendingUntil) managedLaunchPendingUntil = 0;
    else void showDirectLaunchReminder().catch(console.error);
  });
  ipcMain.handle('steam:list', () => listSteamAccounts());
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => Boolean(mainWindow?.isMaximized()));
  ipcMain.handle('steam:open-login', () => openSteamLogin());
  ipcMain.handle('game:running', () => gameMonitor!.read());
  ipcMain.handle('performance:metrics', () => {
    const metrics = app.getAppMetrics();
    return {
      processes: metrics.length,
      cpu: metrics.reduce((sum, item) => sum + item.cpu.percentCPUUsage, 0),
      memoryMiB: metrics.reduce((sum, item) => sum + item.memory.workingSetSize, 0) / 1024,
    };
  });
  ipcMain.handle('game:launch-current', () => launchCurrentGame());
  ipcMain.handle('steam:switch', async (_event, args: { steamId64: string; launchGame: boolean }) => {
    const result = await performSwitch(args.steamId64, args.launchGame);
    await rebuildTray();
    return result;
  });
  ipcMain.handle('library:get', () => store.libraryLayout());
  ipcMain.handle('library:set', (_event, layout, rename) => store.setLibraryLayout(layout, rename));
  ipcMain.handle('profiles:list', () => store.profiles());
  ipcMain.handle('profiles:protected', () => store.isProtected());
  ipcMain.handle('profiles:protect', async (_event, enable: boolean) => {
    const approved = await confirmProtection(mainWindow!, enable);
    return approved ? store.setProtected(enable) : store.isProtected();
  });
  ipcMain.handle('profiles:storage-path', () => store.path());
  ipcMain.handle('profiles:save', (_event, profile: RivalProfile) => store.save(profile));
  ipcMain.handle('profiles:remove', (_event, steamId64: string) => store.remove(steamId64));
  ipcMain.handle('accounts:hidden', () => store.hiddenAccounts());
  ipcMain.handle('accounts:hide', (_event, steamId64: string) => store.hideAccount(steamId64));
  ipcMain.handle('accounts:restore-hidden', (_event, steamId64s?: string[]) => store.restoreHiddenAccounts(Array.isArray(steamId64s) ? steamId64s : undefined));
  ipcMain.handle('profiles:open', (_event, uid: string, source?: PlayerProfileSource) => shell.openExternal(buildPlayerProfileUrl(uid, source)));
  ipcMain.handle('external:open-discord', () => shell.openExternal(DISCORD_INVITE_URL));
  type ProfileRefreshScope = 'summary' | 'full';
  const settleWithSignal = <T,>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  };
  const profileRefreshes = new Map<string, { scope: ProfileRefreshScope; mode: RivalsDataMode; promise: Promise<RivalProfile> }>();
  const performProfileSync = async (steamId64: string, scope: ProfileRefreshScope, mode: RivalsDataMode) => {
    const profile = await store.get(steamId64);
    if (!profile) throw new Error('Save the player identity first.');
    let current = profile;
    // API mode may need to complete a visible Cloudflare verification before
    // the first request can run. The previous 25/60-second limits expired while
    // that verification was still in progress and made healthy requests fail.
    // The API browser has up to 120 seconds to finish Cloudflare verification,
    // and the SDK has 150 seconds. IPC must remain the outermost deadline.
    const timeoutMs = scope === 'summary' ? 165_000 : 195_000;
    const refreshDeadline = AbortSignal.timeout(timeoutMs);
    try {
      let operation: Promise<RivalProfile>;
      switch (mode) {
        case 'rivalsvision': operation = rivalsVisionApi.refresh(profile, refreshDeadline); break;
        case 'extension': operation = rivalsDataBridge.refresh(profile).then((snapshot) => mergeRivalsDataSnapshot(profile, snapshot)); break;
        default: operation = scope === 'summary' ? rivalsDataApi.refreshSummary(profile, refreshDeadline) : rivalsDataApi.refresh(profile, refreshDeadline);
      }
      current = await settleWithSignal(operation, refreshDeadline);
      return store.save(current);
    } catch (error) {
      const message = refreshDeadline.aborted
        ? `Refresh timed out after ${timeoutMs / 1_000} seconds. Cached stats were kept and the remaining accounts will continue.`
        : error instanceof Error ? error.message : 'Player data lookup failed.';
      const disposedBrowserSession = /object has been destroyed|object destroyed|(?:render )?frame was disposed|webcontents (?:was |is )?destroyed|browser session restarted/i.test(message);
      if (profile.stats && (scope === 'summary' || disposedBrowserSession)) {
        const cached = await store.save({ ...profile, status: 'synced', error: undefined, refreshNotice: undefined, refreshMessage: undefined });
        const refreshMessage = disposedBrowserSession
          ? 'The Rivals Data browser session restarted. Cached stats were kept; refresh again when ready.'
          : message;
        const fallback: RivalProfile = { ...cached, refreshNotice: 'cached', refreshMessage };
        return fallback;
      }
      const failed: RivalProfile = { ...current, status: 'error', error: message };
      return store.save(failed);
    }
  };
  const syncProfile = async (steamId64: string, scope: ProfileRefreshScope = 'full'): Promise<RivalProfile> => {
    const { rivalsDataMode: mode } = await store.preferences();
    const inFlight = profileRefreshes.get(steamId64);
    if (inFlight) {
      if (inFlight.mode === mode && (inFlight.scope === 'full' || scope === 'summary')) return inFlight.promise;
      return inFlight.promise.then(() => syncProfile(steamId64, scope));
    }
    const refresh = performProfileSync(steamId64, scope, mode).finally(() => {
      if (profileRefreshes.get(steamId64)?.promise === refresh) profileRefreshes.delete(steamId64);
    });
    profileRefreshes.set(steamId64, { scope, mode, promise: refresh });
    return refresh;
  };
  ipcMain.handle('profiles:sync', (_event, input: string | { steamId64: string; scope?: ProfileRefreshScope }) => {
    const steamId64 = typeof input === 'string' ? input : input.steamId64;
    const scope = typeof input === 'string' ? 'full' : input.scope === 'summary' ? 'summary' : 'full';
    return scope === 'summary' ? syncProfile(steamId64, scope) : syncWithNotification(steamId64);
  });
  ipcMain.handle('profiles:refresh-all', async () => {
    const profiles = await store.profiles();
    const linked = Object.values(profiles).filter((profile) => profile.inGameName.trim() || profile.uid.trim());
    if (!linked.length) return profiles;
    const preferences = await store.preferences();
    let cursor = 0;
    const worker = async () => {
      while (cursor < linked.length) {
        const profile = linked[cursor];
        cursor += 1;
        await syncProfile(profile.steamId64, 'summary');
      }
    };
    // API requests share one protected browser session and are deliberately
    // serialized. Starting parallel deadlines only makes queued accounts time
    // out before their request begins. The extension can safely run two jobs.
    const concurrency = preferences.rivalsDataMode === 'api' ? 1 : 2;
    await Promise.all(Array.from({ length: Math.min(concurrency, linked.length) }, worker));
    return store.profiles();
  });
  ipcMain.handle('players:search', async (_event, query: string) => {
    const uid = query.trim();
    const { rivalsDataMode } = await store.preferences();
    if (rivalsDataMode === 'rivalsvision' && /^\d+$/.test(uid)) return [await rivalsVisionApi.trackedPlayer(uid)];
    return rivalsDataApi.searchPlayers(query);
  });
  ipcMain.handle('top-sniper:list', () => rivalsDataApi.topSnipers());
  ipcMain.handle('players:favorites', () => store.favoritePlayers());
  ipcMain.handle('players:favorite-save', (_event, player: TrackedPlayer) => store.saveFavoritePlayer(player));
  ipcMain.handle('players:favorite-remove', (_event, uid: string) => store.removeFavoritePlayer(uid));
  ipcMain.handle('players:favorites-refresh', async () => {
    const favorites = await store.favoritePlayers();
    if (!favorites.length) return favorites;
    const { rivalsDataMode } = await store.preferences();
    if (rivalsDataMode !== 'rivalsvision') return store.updateFavoritePlayers(await rivalsDataApi.refreshTrackedPlayers(favorites));
    const refreshed: TrackedPlayer[] = [];
    for (const player of favorites) {
      const next = await rivalsVisionApi.trackedPlayer(player.uid, true).catch(() => undefined);
      if (next) refreshed.push(next);
    }
    if (!refreshed.length) throw new Error('Could not refresh favorites from RivalsVision.');
    return store.updateFavoritePlayers(refreshed);
  });
  ipcMain.handle('players:post-match-refresh', (_event, players: Array<Pick<TrackedPlayer, 'uid' | 'name'>>) => rivalsDataApi.refreshPostMatchPlayers(players));
  ipcMain.handle('rivals-data-extension:status', () => rivalsDataBridge.status());
  ipcMain.handle('rivals-data-extension:open-folder', () => shell.showItemInFolder(path.join(extensionPath, 'manifest.json')));
  ipcMain.handle('rivalsvision-live:check', async (event, steamId64: string) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('RivalsVision live search is available in the main window.');
    const request = ++rivalsVisionLiveRequest;
    if ((await store.preferences()).rivalsDataMode !== 'rivalsvision') throw new Error('Select the RivalsVision connection first.');
    const profile = await store.get(steamId64);
    if (request !== rivalsVisionLiveRequest) return { status: 'unavailable', message: 'RivalsVision live search stopped.' };
    return rivalsVisionLiveBrowser.check(profile?.uid.trim() ?? '');
  });
  ipcMain.handle('rivalsvision-live:stop', (event, uid: string) => {
    if (event.sender !== mainWindow?.webContents) return;
    rivalsVisionLiveRequest += 1;
    rivalsVisionLiveBrowser.stop(uid);
  });
  ipcMain.handle('live-match:check', async (_event, args: { steamId64: string; forceRefresh: boolean; restart?: boolean }) => {
    const profile = await store.get(args.steamId64);
    if (!profile) throw new Error('Save the player identity first.');
    const preferences = await store.preferences();
    if (preferences.rivalsDataMode === 'rivalsvision') throw new Error('Use the RivalsVision live search.');
    const snapshot = preferences.rivalsDataMode === 'extension'
      ? await rivalsDataBridge.liveMatch(profile, Boolean(args.forceRefresh), Boolean(args.restart))
      : await rivalsDataApi.liveMatch(profile, Boolean(args.forceRefresh || args.restart));
    return { ...snapshot, playerName: profile.inGameName || profile.uid, refreshCycles: args.forceRefresh ? 1 : 0 };
  });
  ipcMain.handle('preferences:get', () => store.preferences());
  ipcMain.handle('updates:status', () => updateStatus);
  ipcMain.handle('updates:check', () => checkForUpdates());
  ipcMain.handle('updates:install', () => {
    if (updateStatus.state !== 'downloaded') throw new Error('No downloaded update is ready to install.');
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
  });
  ipcMain.handle('preferences:set', async (_event, args: { key: keyof AppPreferences; value: unknown }) => {
    const previous = await store.preferences();
    if (!Object.prototype.hasOwnProperty.call(previous, args.key) || typeof args.value !== typeof previous[args.key]) throw new Error('Unknown preference.');
    if ((args.key === 'discordRichPresence' || args.key === 'quickSwitchShortcut' || args.key === 'matchNotifications' || args.key === 'backgroundMonitoring' || args.key === 'skipLauncher' || args.key === 'directLaunchReminder' || args.key === 'autoUpdates') && typeof args.value !== 'boolean') throw new Error('This preference must be on or off.');
    if (args.key === 'quickAccessShortcut' && (typeof args.value !== 'string' || !args.value.trim())) throw new Error('Enter a valid keyboard shortcut.');
    if (args.key === 'closeAction' && !['ask', 'tray', 'quit'].includes(String(args.value))) throw new Error('Choose a valid close behavior.');
    if (args.key === 'discordSecondLine' && (typeof args.value !== 'string' || args.value.length > 100 || /[\r\n]/.test(args.value))) throw new Error('Use a single line of up to 100 characters.');
    if (args.key === 'startupMode' && !['window', 'tray', 'off'].includes(String(args.value))) throw new Error('Choose a valid startup behavior.');
    if (args.key === 'rivalsDataMode' && args.value !== 'extension' && args.value !== 'api' && args.value !== 'rivalsvision') throw new Error('Choose a valid Rivals Data connection.');
    if (args.key === 'theme' && !['nebula', 'tide', 'ember', 'verdant'].includes(String(args.value))) throw new Error('Choose a valid theme preset.');
    const preferences = { ...previous, [args.key]: args.value } as AppPreferences;
    try {
      if (args.key === 'quickSwitchShortcut' || args.key === 'quickAccessShortcut') await registerQuickShortcut(preferences);
      if (args.key === 'startupMode') applyStartupMode(preferences.startupMode);
      await store.savePreferences(preferences);
      if (args.key === 'discordRichPresence') await discord.setEnabled(preferences.discordRichPresence);
      if (args.key === 'autoUpdates') await configureUpdates(preferences, preferences.autoUpdates);
    } catch (error) {
      if (args.key === 'quickSwitchShortcut' || args.key === 'quickAccessShortcut') await registerQuickShortcut(previous).catch(() => undefined);
      if (args.key === 'startupMode') applyStartupMode(previous.startupMode);
      throw error;
    }
    await configureMonitoring(preferences);
    return preferences;
  });
  ipcMain.handle('app-prompt:respond', async (_event, args: { id: string; choice: 'tray' | 'quit' | 'keep' | 'restart'; remember?: boolean }) => {
    const prompt = pendingAppPrompt;
    if (!prompt || prompt.id !== args.id) return;
    pendingAppPrompt = null;
    if (prompt.type === 'close') {
      if (args.choice !== 'tray' && args.choice !== 'quit') throw new Error('Invalid close choice.');
      closePromptOpen = false;
      const action: AppPreferences['closeAction'] = args.choice;
      if (args.remember) {
        const saved = await store.savePreferences({ ...await store.preferences(), closeAction: action });
        mainWindow?.webContents.send('preferences:changed', saved);
      }
      if (action === 'quit') { quitting = true; app.quit(); }
      else mainWindow?.hide();
      return;
    }
    if (args.choice !== 'keep' && args.choice !== 'restart') throw new Error('Invalid instance choice.');
    duplicatePromptOpen = false;
    if (args.choice === 'restart') {
      quitting = true;
      app.relaunch();
      app.quit();
    } else showMainWindow();
  });
  ipcMain.handle('profiles:export', async (_event, passphrase: string) => {
    const chosen = await dialog.showSaveDialog(mainWindow!, { title: 'Export shareable Rival Shift profile pack', defaultPath: `rival-shift-profile-pack-${new Date().toISOString().slice(0, 10)}.rsbackup`, filters: [{ name: 'Rival Shift encrypted profile pack', extensions: ['rsbackup'] }] });
    if (chosen.canceled || !chosen.filePath) return { canceled: true };
    await writeFile(chosen.filePath, await encryptProfileBackup(await store.profiles(), passphrase), 'utf8');
    return { canceled: false, path: chosen.filePath };
  });
  ipcMain.handle('profiles:import', async (_event, passphrase: string) => {
    const chosen = await dialog.showOpenDialog(mainWindow!, { title: 'Import Rival Shift profile pack', properties: ['openFile'], filters: [{ name: 'Rival Shift encrypted profile pack', extensions: ['rsbackup'] }] });
    if (chosen.canceled || !chosen.filePaths[0]) return { canceled: true, count: 0, profiles: await store.profiles() };
    const incoming = await decryptProfileBackup(await readFile(chosen.filePaths[0], 'utf8'), passphrase);
    const profiles = await store.replaceProfiles({ ...await store.profiles(), ...incoming });
    await rebuildTray();
    return { canceled: false, count: Object.keys(incoming).length, profiles };
  });
  ipcMain.handle('launcher-skip:status', () => getLauncherSkipStatus());
  ipcMain.handle('launcher-skip:set', async (_event, enabled: boolean) => {
    const next = Boolean(enabled);
    if (await isMarvelRivalsRunning()) throw new Error('Close Marvel Rivals and its launcher before changing Skip Launcher.');
    const status = await setLauncherSkip(next);
    const preferences = await store.savePreferences({ ...await store.preferences(), skipLauncher: next });
    mainWindow?.webContents.send('preferences:changed', preferences);
    return status;
  });
  ipcMain.handle('discord:status', () => discord.getStatus());
  ipcMain.handle('discord:reconnect', () => discord.connect());
  ipcMain.handle('discord:update', (_event, args: { accountCount: number; selectedName: string; rank: string; rankIconUrl: string; liveGame?: DiscordLivePresence }) => discord.update(args.accountCount, args.selectedName, args.rank, args.rankIconUrl, args.liveGame));
  createWindow(!startedInTray);
  const trayIconPath = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', 'rivals-rush-icon.png') : path.join(app.getAppPath(), 'public', 'rivals-rush-icon.png');
  tray = new Tray(nativeImage.createFromPath(trayIconPath).resize({ width: 18, height: 18 }));
  tray.setToolTip('Rival Shift');
  tray.on('double-click', showMainWindow);
  void rebuildTray();
  void registerQuickShortcut().catch((error) => console.error('Could not register quick-access shortcut:', error));
  void configureMonitoring();
  void configureUpdates(existingPreferences, true);
  void gameMonitor.start();
  void store.preferences().then((preferences) => applyStartupMode(preferences.startupMode));
  discord.start(existingPreferences.discordRichPresence);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { quitting = true; if (monitoringTimer) clearInterval(monitoringTimer); gameMonitor?.stop(); if (updateTimer) clearInterval(updateTimer); globalShortcut.unregisterAll(); rivalsDataBridge?.close(); rivalsVisionLiveRequest += 1; rivalsVisionLiveBrowser.stop(); void discord?.stop(); });
app.on('window-all-closed', () => {});
