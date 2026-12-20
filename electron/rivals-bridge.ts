import { BridgeAuth } from './bridge-security';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { buildPlayerProfileUrl } from './data-sources';
import type { HeroPerformance, HeroProficiency, LiveMatchSnapshot, MatchSummary, PlayerSkin, RivalProfile, RivalsDataExtensionStatus } from './types';

export const RIVALS_BRIDGE_PORT = 38573;
export const RIVALS_DATA_EXTENSION_VERSION = '0.9.53';

export type RivalsDataPageSnapshot = {
  uid?: string;
  name?: string;
  rank?: string;
  rankScore?: number;
  rankProgress?: number;
  peakRank?: string;
  peakRankScore?: number;
  peakRankIconUrl?: string;
  level?: number;
  winRate?: number;
  wins?: number;
  losses?: number;
  matches?: number;
  kd?: number;
  rankIconUrl?: string;
  rankIconRemoteUrl?: string;
  heroes?: Array<{ name: string; iconUrl?: string }>;
  heroStats?: HeroPerformance[];
  proficiency?: HeroProficiency[];
  skins?: PlayerSkin[];
  matchHistory?: MatchSummary[];
  pageUrl?: string;
};

type Job = {
  id: string;
  uid: string;
  url: string;
  createdAt: number;
  claimedAt?: number;
  resolve: (snapshot: RivalsDataPageSnapshot | LiveMatchSnapshot) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
  kind?: 'profile' | 'live-match';
  forceRefresh?: boolean;
};

const MARVEL_RANK_PATTERN = /^(?:(?:Bronze|Silver|Gold|Platinum|Diamond|Grandmaster|Celestial)\s+[123]|Eternity|One Above All)$/i;

function validRank(value?: string): string | undefined {
  const rank = value?.trim();
  return rank && MARVEL_RANK_PATTERN.test(rank) ? rank : undefined;
}

const maxBody = 12_000_000;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw new Error('Payload is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function mergeRivalsDataSnapshot(profile: RivalProfile, snapshot: RivalsDataPageSnapshot): RivalProfile {
  const heroes = (snapshot.heroes ?? []).filter((hero) => hero.name.trim());
  const heroStats = (snapshot.heroStats ?? []).filter((hero) => hero.name.trim());
  const proficiency = (snapshot.proficiency ?? []).filter((hero) => hero.name.trim());
  const skins = (snapshot.skins ?? []).filter((skin) => skin.name.trim());
  const matchHistory = (snapshot.matchHistory ?? []).filter((match) => match.mode.trim());
  const rank = validRank(snapshot.rank);
  const peakRank = validRank(snapshot.peakRank);
  const rankAssetUrl = rank ? `https://rivalsdata.com/assets/ranks/${rank.replace(/\s+[123]$/, '').toLowerCase().replace(/\s+/g, '-')}.webp` : undefined;
  const rankProgress = snapshot.rankProgress == null ? undefined : Math.max(-30, Math.min(100, Math.floor(snapshot.rankProgress)));
  const heroIcons = { ...(profile.stats?.heroIcons ?? {}) };
  for (const hero of heroes) if (hero.iconUrl) heroIcons[hero.name.trim()] = hero.iconUrl;
  for (const hero of heroStats) if (hero.iconUrl) heroIcons[hero.name.trim()] = hero.iconUrl;
  for (const hero of proficiency) if (hero.iconUrl) heroIcons[hero.name.trim()] = hero.iconUrl;
  return {
    ...profile,
    // The UID and in-game name were explicitly linked by the user. Page
    // headings can temporarily contain placeholders such as "Loading Profile".
    uid: profile.uid,
    inGameName: profile.inGameName,
    updatedAt: new Date().toISOString(),
    status: 'synced',
    error: undefined,
    stats: {
      ...profile.stats,
      ...(rank ? { rank } : {}),
      ...(snapshot.rankScore != null ? { rankScore: snapshot.rankScore } : {}),
      ...(rankProgress != null ? { rankProgress, rankProgressMax: 100 } : {}),
      ...(peakRank ? { peakRank } : {}),
      ...(peakRank && snapshot.peakRankScore != null ? { peakRankScore: snapshot.peakRankScore } : {}),
      ...(peakRank ? { peakRankIconUrl: snapshot.peakRankIconUrl || `https://rivalsdata.com/assets/ranks/${peakRank.replace(/\s+[123]$/, '').toLowerCase().replace(/\s+/g, '-')}.webp` } : {}),
      ...(snapshot.level != null ? { level: snapshot.level } : {}),
      ...(snapshot.winRate != null ? { winRate: snapshot.winRate } : {}),
      ...(snapshot.wins != null ? { wins: snapshot.wins } : {}),
      ...(snapshot.losses != null ? { losses: snapshot.losses } : {}),
      ...(snapshot.matches != null ? { matches: snapshot.matches } : {}),
      ...(snapshot.kd != null ? { kd: snapshot.kd } : {}),
      ...(heroes.length ? { heroes: heroes.map((hero) => hero.name.trim()) } : {}),
      ...(Object.keys(heroIcons).length ? { heroIcons } : {}),
      ...(heroStats.length ? { heroStats } : {}),
      ...(proficiency.length ? { proficiency } : {}),
      ...(skins.length ? { skins } : {}),
      ...(matchHistory.length ? { matchHistory } : {}),
      ...(rank ? { rankIconUrl: snapshot.rankIconUrl || rankAssetUrl } : {}),
      ...(rank ? { rankIconRemoteUrl: snapshot.rankIconRemoteUrl || rankAssetUrl } : {}),
      syncedAt: new Date().toISOString(),
      source: 'Rivals Data via browser extension',
    },
  };
}

export class RivalsDataBridge {
  private server?: Server;
  private unavailable = '';
  private readonly auth: BridgeAuth;
  private lastSeenAt = 0;
  private lastExtensionVersion = '';
  private lastJobError = '';
  private readonly jobs = new Map<string, Job>();
  private readonly cancellations = new Map<string, number>();

  constructor(
    private readonly extensionPath: string,
    private readonly listenPort = RIVALS_BRIDGE_PORT,
    key?: string,
  ) { this.auth = new BridgeAuth(key); }

  markUnavailable(message: string) {
    this.unavailable = message;
  }

  async start(): Promise<void> {
    if (this.server) return;
    this.server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
      void this.route(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(400);
        response.end();
      });
    });
    this.server.maxConnections = 16;
    this.server.setTimeout(15_000);
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(this.listenPort, '127.0.0.1', () => {
        this.server!.off('error', reject);
        resolve();
      });
    });
  }

  port(): number {
    const address = this.server?.address();
    return typeof address === 'object' && address ? address.port : this.listenPort;
  }

  status(): RivalsDataExtensionStatus {
    const recentlySeen = Date.now() - this.lastSeenAt < 12_000;
    const connected = recentlySeen && this.lastExtensionVersion === RIVALS_DATA_EXTENSION_VERSION;
    return {
      connected,
      lastSeen: this.lastSeenAt ? new Date(this.lastSeenAt).toISOString() : null,
      extensionPath: this.extensionPath,
      pendingJobs: this.jobs.size,
      version: this.lastExtensionVersion || null,
      message: this.unavailable ? this.unavailable : recentlySeen && !connected
        ? `Your browser is running extension v${this.lastExtensionVersion || 'an older release'}. Reload it to activate v${RIVALS_DATA_EXTENSION_VERSION}.`
        : connected
        ? (this.lastJobError ? `Extension connected. Last refresh failed: ${this.lastJobError}` : 'Rivals Data browser extension connected and ready.')
        : 'Use Show folder and load this computer’s paired extension with Load unpacked. Remove the old extension first. Keep this folder private.',
    };
  }

  async refresh(profile: RivalProfile): Promise<RivalsDataPageSnapshot> {
    const profileUrl = buildPlayerProfileUrl(profile.uid);
    const extension = this.status();
    if (!extension.connected) throw new Error(extension.message);
    const id = randomUUID();
    return new Promise<RivalsDataPageSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.jobs.delete(id);
        this.cancellations.set(id, Date.now());
        this.lastJobError = `Rivals Data did not finish loading ${profile.inGameName || profile.uid} within 60 seconds.`;
        reject(new Error(this.lastJobError));
      }, 60_000);
      this.jobs.set(id, {
        id,
        uid: profile.uid.trim(),
        url: profileUrl,
        createdAt: Date.now(),
        resolve: resolve as (snapshot: RivalsDataPageSnapshot | LiveMatchSnapshot) => void,
        reject,
        timer,
      });
    });
  }

  async liveMatch(profile: RivalProfile, forceRefresh = false, restart = false): Promise<LiveMatchSnapshot> {
    if (!profile.uid.trim()) throw new Error('Add a Marvel Rivals UID before checking the live match.');
    const extension = this.status();
    if (!extension.connected) throw new Error(extension.message);
    if (restart) this.cancelLiveMatchJobs(profile.uid.trim());
    const id = randomUUID();
    return new Promise<LiveMatchSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.jobs.delete(id);
        this.lastJobError = `Rivals Data did not finish checking the live match and peak ranks for ${profile.inGameName || profile.uid} within two minutes.`;
        reject(new Error(this.lastJobError));
      }, 120_000);
      this.jobs.set(id, {
        id,
        uid: profile.uid.trim(),
        url: buildPlayerProfileUrl(profile.uid),
        createdAt: Date.now(),
        resolve: resolve as (snapshot: RivalsDataPageSnapshot | LiveMatchSnapshot) => void,
        reject,
        timer,
        kind: 'live-match',
        forceRefresh,
      });
    });
  }

  private cancelLiveMatchJobs(uid: string): void {
    for (const job of [...this.jobs.values()]) {
      if (job.kind !== 'live-match' || job.uid !== uid) continue;
      clearTimeout(job.timer);
      this.jobs.delete(job.id);
      this.cancellations.set(job.id, Date.now());
      job.reject(new Error('Live-match check restarted from the beginning.'));
    }
  }

  close(): void {
    for (const job of this.jobs.values()) {
      clearTimeout(job.timer);
      job.reject(new Error('Rival Shift closed before the player-data refresh completed.'));
    }
    this.jobs.clear();
    this.cancellations.clear();
    this.server?.close();
    this.server = undefined;
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let sign: ((status: number, text: string) => string) | undefined;
    const reply = (status: number, value: unknown) => {
      const text = JSON.stringify(value);
      if (sign) response.setHeader('X-Rival-Signature', sign(status, text));
      response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(text);
    };
    const host = '127.0.0.1:' + this.port();
    const origin = request.headers.origin;
    if (request.headers.host !== host || !request.url?.startsWith('/v1/') ||
        (origin !== undefined && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))) {
      return reply(403, { error: 'Forbidden' });
    }
    const url = new URL(request.url, 'http://' + host);
    if (url.pathname === '/v1/health' && request.method === 'GET') {
      return reply(200, { ok: true, connected: this.status().connected });
    }
    const signature = request.headers['x-rival-signature'];
    if (!['GET', 'POST'].includes(request.method ?? '') || typeof signature !== 'string' ||
        !/^[a-f0-9]{64}$/.test(signature) || !request.headers['x-rival-nonce']) {
      return reply(401, { error: 'Pair the browser extension.' });
    }
    if (Number(request.headers['content-length']) > maxBody) return reply(413, { error: 'Payload is too large.' });
    const raw = request.method === 'POST' ? await readBody(request) : '';
    sign = this.auth.verify(request, raw);
    if (!sign) return reply(401, { error: 'Invalid bridge request.' });
    const extensionVersion = url.searchParams.get('version') ?? '';
    if (extensionVersion !== RIVALS_DATA_EXTENSION_VERSION) {
      this.lastSeenAt = Date.now();
      this.lastExtensionVersion = extensionVersion.slice(0, 32);
      return reply(409, { error: this.status().message });
    }
    if (url.pathname === '/v1/status' && request.method === 'GET') {
      this.lastSeenAt = Date.now();
      this.lastExtensionVersion = extensionVersion;
      return reply(200, { ok: true, ...this.status() });
    }
    if (url.pathname === '/v1/jobs/cancelled' && request.method === 'GET') {
      this.lastSeenAt = Date.now();
      this.lastExtensionVersion = extensionVersion;
      const cutoff = Date.now() - 60_000;
      for (const [id, at] of this.cancellations) if (at < cutoff) this.cancellations.delete(id);
      return reply(200, [...this.cancellations.keys()]);
    }
    if (url.pathname === '/v1/jobs' && request.method === 'GET') {
      this.lastSeenAt = Date.now();
      this.lastExtensionVersion = extensionVersion;
      const available = [...this.jobs.values()].filter((job) => !job.claimedAt || Date.now() - job.claimedAt > 30_000);
      for (const job of available) job.claimedAt = Date.now();
      return reply(200, available.map(({ id, uid, url: profileUrl, kind, forceRefresh }) => ({ id, uid, url: profileUrl, kind, forceRefresh })));
    }
    const complete = url.pathname.match(/^\/v1\/jobs\/([^/]+)\/(complete|fail)$/);
    if (complete && request.method === 'POST') {
      this.lastSeenAt = Date.now();
      this.lastExtensionVersion = extensionVersion;
      const job = this.jobs.get(complete[1]);
      if (!job) return reply(404, { error: 'Refresh job was not found or already expired.' });
      try {
        const body = JSON.parse(raw);
        if (!job.claimedAt || !body || typeof body !== 'object' || Array.isArray(body) ||
            (body.uid != null && String(body.uid) !== job.uid)) {
          return reply(400, { error: 'Invalid job result.' });
        }
        clearTimeout(job.timer);
        this.jobs.delete(job.id);
        if (complete[2] === 'fail') {
          this.lastJobError = String(body.error || 'Player-data refresh failed.');
          job.reject(new Error(this.lastJobError));
        } else {
          this.lastJobError = '';
          job.resolve(body as RivalsDataPageSnapshot);
        }
        return reply(200, { ok: true });
      } catch (error) {
        return reply(400, { error: error instanceof Error ? error.message : 'Invalid payload.' });
      }
    }
    return reply(404, { error: 'Not found.' });
  }
}
