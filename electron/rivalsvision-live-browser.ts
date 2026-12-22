import { BrowserWindow, session } from 'electron';
import { buildPlayerProfileUrl, type RivalsVisionLiveReply } from './data-sources';

type Watch = {
  uid: string;
  window: BrowserWindow;
  latest?: RivalsVisionLiveReply;
  delivered?: RivalsVisionLiveReply;
  fullGame?: { game: object; version: unknown };
  listeners: Set<(reply: RivalsVisionLiveReply) => void>;
};

const STOPPED: RivalsVisionLiveReply = { status: 'unavailable', message: 'RivalsVision live search stopped.' };

export class RivalsVisionLiveBrowser {
  private active?: Watch;

  stop(uid?: string) {
    const watch = this.active;
    if (!watch || (uid && uid !== watch.uid)) return;
    this.active = undefined;
    this.publish(watch, STOPPED);
    if (!watch.window.isDestroyed()) watch.window.destroy();
  }

  async check(uid: string): Promise<RivalsVisionLiveReply> {
    if (!/^\d+$/.test(uid)) return { status: 'unavailable', message: 'Link the active Steam account to a Marvel Rivals UID.' };
    const watch = this.active?.uid === uid ? this.active : this.start(uid);
    if (watch.latest && (watch.latest !== watch.delivered || watch.latest.status === 'unavailable')) {
      watch.delivered = watch.latest;
      return watch.latest;
    }
    return new Promise((resolve) => {
      const finish = (reply: RivalsVisionLiveReply) => {
        clearTimeout(timer);
        clearTimeout(reload);
        watch.listeners.delete(finish);
        watch.delivered = reply;
        resolve(reply);
      };
      const timer = setTimeout(() => finish({ status: 'retry', message: 'Waiting for the RivalsVision live feed.' }), 15_000);
      // Let an in-flight poll finish before reloading a page that has paused its own polling.
      const reload = watch.latest ? setTimeout(() => {
        if (this.active === watch && !watch.window.webContents.isLoadingMainFrame()) watch.window.webContents.reload();
      }, 6_000) : undefined;
      watch.listeners.add(finish);
    });
  }

  private publish(watch: Watch, reply: RivalsVisionLiveReply) {
    watch.latest = reply;
    for (const listener of watch.listeners) listener(reply);
  }

  private start(uid: string): Watch {
    this.stop();
    const url = buildPlayerProfileUrl(uid, 'rivalsvision-live');
    const liveUrl = `https://rivalsvision.com/api/players/${uid}/live-game`;
    const localSession = session.fromPartition('rival-shift-rivalsvision-live');
    localSession.setPermissionCheckHandler(() => false);
    localSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    // The dashboard uses JSON. This isolated session never displays artwork or video.
    localSession.webRequest.onBeforeRequest((request, callback) => {
      callback({ cancel: ['image', 'media', 'font'].includes(request.resourceType) });
    });
    const window = new BrowserWindow({ show: false, webPreferences: { session: localSession, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: true } });
    const watch: Watch = { uid, window, listeners: new Set() };
    this.active = watch;
    const contents = window.webContents;
    const debuggerClient = contents.debugger;
    const pending = new Set<string>();
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => { if (event.url !== url) event.preventDefault(); });
    contents.on('will-redirect', (event) => { if (event.isMainFrame && event.url !== url) event.preventDefault(); });
    const unavailable = (message: string) => {
      if (this.active === watch) this.publish(watch, { status: 'unavailable', message });
    };
    contents.on('render-process-gone', () => unavailable('The RivalsVision browser session closed. Start the search again.'));
    debuggerClient.on('detach', () => unavailable('The RivalsVision live feed disconnected. Start the search again.'));
    debuggerClient.on('message', (_event, method, params) => {
      if (this.active !== watch) return;
      const id = params.requestId as string;
      if (method === 'Network.responseReceived' && params.type === 'Document' && params.response?.url === url && params.response.status >= 400) {
        unavailable(`RivalsVision live page returned HTTP ${params.response.status}.`);
      } else if (method === 'Network.responseReceived' && params.response?.url === liveUrl) {
        const status = Number(params.response.status);
        if (status === 429 || status >= 500) {
          this.publish(watch, { status: 'retry', message: `RivalsVision returned HTTP ${status}.`, retryAfterMs: status === 429 ? 30_000 : undefined });
        } else if (status >= 400) unavailable(`RivalsVision live feed returned HTTP ${status}.`);
        else pending.add(id);
      } else if (method === 'Network.loadingFailed') pending.delete(id);
      else if (method === 'Network.loadingFinished' && pending.delete(id)) {
        void debuggerClient.sendCommand('Network.getResponseBody', { requestId: id }).then((result) => {
          if (this.active !== watch) return;
          const decoded = result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body;
          const payload = JSON.parse(decoded) as Record<string, unknown>;
          if (!payload || String(payload.uid) !== uid || typeof payload.state !== 'string') return;
          if (payload.game && typeof payload.game === 'object') watch.fullGame = { game: payload.game, version: payload.game_version };
          else if (payload.game_unchanged === true && watch.fullGame && watch.fullGame.version === payload.game_version) payload.game = watch.fullGame.game;
          else watch.fullGame = undefined;
          this.publish(watch, { status: 'ok', payload });
        }).catch(() => {
          // Navigation can invalidate an in-flight response body. Keep waiting for the next poll.
        });
      }
    });
    // Give the hidden window a renderer target before enabling Network events.
    void contents.loadURL('about:blank').then(async () => {
      if (this.active !== watch) return;
      debuggerClient.attach('1.3');
      await debuggerClient.sendCommand('Network.enable');
      if (this.active === watch) await contents.loadURL(url);
    }).catch(() => unavailable('Could not open the RivalsVision live page.'));
    return watch;
  }
}
