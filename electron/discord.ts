import { Client } from '@xhayper/discord-rpc';
import type { DiscordLivePresence, DiscordStatus } from './types';

type StatusListener = (status: DiscordStatus) => void;
export const DISCORD_APPLICATION_ID = '1535197736289439786';
export const RIVAL_SHIFT_WEBSITE_URL = 'https://rivalshift.xislow.dev';
const DISCORD_ICON_URL = 'https://raw.githubusercontent.com/XiSl0w/rivals-shift/private-source/build/discord-rs.png';

const DISCORD_RANK_ICON_URLS: Record<string, string> = {
  bronze: 'https://rivalsdata.com/assets/ranks/bronze.webp',
  silver: 'https://rivalsdata.com/assets/ranks/silver.webp',
  gold: 'https://rivalsdata.com/assets/ranks/gold.webp',
  platinum: 'https://rivalsdata.com/assets/ranks/platinum.webp',
  diamond: 'https://rivalsdata.com/assets/ranks/diamond.webp',
  grandmaster: 'https://rivalsdata.com/assets/ranks/grandmaster.webp',
  celestial: 'https://rivalsdata.com/assets/ranks/celestial.webp',
  eternity: 'https://rivalsdata.com/assets/ranks/eternity.webp',
  'one above all': 'https://rivalsdata.com/assets/ranks/one-above-all.webp',
};

export function discordRankIconUrl(rank: string, fallbackUrl = ''): string | undefined {
  const tier = rank.trim().replace(/\s+(?:[123]|I{1,3})$/i, '').toLowerCase();
  return DISCORD_RANK_ICON_URLS[tier] ?? (/^https:\/\//i.test(fallbackUrl) ? fallbackUrl : undefined);
}

export function discordPresenceStartedAt(fallback: Date, liveGame?: DiscordLivePresence): Date {
  if (liveGame?.status !== 'in-game') return fallback;
  const start = Date.parse(liveGame.startedAt || '');
  if (Number.isFinite(start) && start > 0 && start <= Date.now()) return new Date(start);
  if (!liveGame.elapsed || !liveGame.checkedAt) return fallback;
  const parts = liveGame.elapsed.split(':').map(Number);
  if ((parts.length !== 2 && parts.length !== 3) || parts.some((part) => !Number.isFinite(part) || part < 0)) return fallback;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  const checkedAt = Date.parse(liveGame.checkedAt);
  const timestamp = checkedAt - seconds * 1000;
  return Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp) : fallback;
}

export function buildDiscordActivity(accountCount: number, selectedName: string, startedAt: Date, rank = '', rankIconUrl = '', liveGame?: DiscordLivePresence) {
  const identified = Boolean(selectedName && rank);
  const count = accountCount === 1 ? '1 Account' : `${accountCount} Accounts`;
  const showCount = !liveGame?.hideCount;
  const points = liveGame?.points;
  const rating = Number.isFinite(points) && rank !== 'Unranked' ? `${rank} · ${points} RS` : rank;
  const publicRankIconUrl = identified ? discordRankIconUrl(rank, rankIconUrl) : undefined;
  const details = identified ? `${selectedName} · ${rating}` : 'Marvel Rivals Accounts Manager';
  let state = showCount ? `${count} Ready To Shift` : 'Ready To Shift';
  if (identified) {
    state = showCount ? `Managing ${accountCount} ${accountCount === 1 ? 'account' : 'accounts'}` : 'Managing accounts';
    if (liveGame?.status === 'checking') state = 'Looking for a live match…';
    if (liveGame?.status === 'offline') state = 'Waiting for the next match';
    if (liveGame?.status === 'in-game') state = [liveGame.mode, liveGame.map].filter(Boolean).join(' · ') || 'Match in progress';
    state = liveGame?.customLine?.trim() || state;
  }
  return {
    details,
    state,
    startTimestamp: identified ? discordPresenceStartedAt(startedAt, liveGame) : startedAt,
    largeImageKey: DISCORD_ICON_URL,
    largeImageText: 'Rival Shift · Marvel Rivals Companion',
    ...(publicRankIconUrl ? { smallImageKey: publicRankIconUrl, smallImageText: rating } : {}),
    buttons: [
      { label: 'Get Rival Shift', url: RIVAL_SHIFT_WEBSITE_URL },
      { label: 'Join Discord', url: 'https://discord.gg/dae6UVsgJM' },
    ],
    instance: false,
  };
}

export class DiscordPresence {
  private client?: Client;
  private retryTimer?: NodeJS.Timeout;
  private connecting?: Promise<DiscordStatus>;
  private stopped = false;
  private enabled = true;
  private status: DiscordStatus = { enabled: true, clientId: DISCORD_APPLICATION_ID, state: 'connecting', message: 'Connecting to Discord…' };
  private accountCount = 0;
  private selectedName = '';
  private rank = '';
  private rankIconUrl = '';
  private liveGame?: DiscordLivePresence;
  private readonly startedAt = new Date();
  constructor(private readonly onStatus: StatusListener) {}

  getStatus(): DiscordStatus { return { ...this.status }; }

  private publish(status: DiscordStatus) {
    this.status = status;
    this.onStatus(this.getStatus());
  }

  start(enabled = true): void {
    this.stopped = false;
    void this.setEnabled(enabled);
  }

  async setEnabled(enabled: boolean): Promise<DiscordStatus> {
    this.enabled = enabled;
    if (!enabled) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
      await this.disconnect();
      this.publish({ enabled: false, clientId: DISCORD_APPLICATION_ID, state: 'disabled', message: 'Rich Presence is turned off.' });
      return this.getStatus();
    }
    if (!this.stopped) {
      const pendingConnection = this.connecting;
      if (pendingConnection) {
        void pendingConnection.then(() => {
          if (this.enabled && !this.stopped && this.status.state === 'disabled') void this.connect();
        });
      } else void this.connect();
    }
    return this.getStatus();
  }

  private scheduleReconnect() {
    if (this.stopped || !this.enabled || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.connect();
    }, 15_000);
  }

  async connect(): Promise<DiscordStatus> {
    if (this.stopped || !this.enabled) return this.getStatus();
    if (this.connecting) return this.connecting;
    this.connecting = this.connectOnce();
    try { return await this.connecting; }
    finally { this.connecting = undefined; }
  }

  private async connectOnce(): Promise<DiscordStatus> {
    await this.disconnect();
    if (this.stopped || !this.enabled) return this.getStatus();
    this.publish({ enabled: true, clientId: DISCORD_APPLICATION_ID, state: 'connecting', message: 'Connecting to Discord…' });
    const client = new Client({ clientId: DISCORD_APPLICATION_ID });
    this.client = client;
    client.on('disconnected', () => {
      if (this.client === client) {
        this.client = undefined;
        this.publish({ enabled: true, clientId: DISCORD_APPLICATION_ID, state: 'error', message: 'Discord is closed. Rival Shift will reconnect automatically.' });
        this.scheduleReconnect();
      }
    });
    try {
      await Promise.race([
        client.login(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Discord connection timed out.')), 6500)),
      ]);
      if (this.client !== client || !this.enabled) return this.getStatus();
      await this.updateActivity();
      this.publish({ enabled: true, clientId: DISCORD_APPLICATION_ID, state: 'connected', message: 'Rich Presence is active.' });
    } catch {
      if (this.client === client) {
        await client.destroy().catch(() => undefined);
        this.client = undefined;
        this.publish({ enabled: true, clientId: DISCORD_APPLICATION_ID, state: 'error', message: 'Discord is closed. Rival Shift will reconnect automatically.' });
        this.scheduleReconnect();
      }
    }
    return this.getStatus();
  }

  async update(accountCount: number, selectedName = '', rank = '', rankIconUrl = '', liveGame?: DiscordLivePresence): Promise<void> {
    this.accountCount = Math.max(0, accountCount);
    this.selectedName = selectedName.trim();
    this.rank = rank.trim();
    this.rankIconUrl = rankIconUrl.trim();
    if (liveGame?.status === 'in-game' && selectedName && rank) {
      const previous = this.liveGame;
      const sameMatch = previous?.status === 'in-game' && previous.matchId === liveGame.matchId;
      const fallback = sameMatch && previous.startedAt ? new Date(previous.startedAt) : new Date();
      liveGame = { ...liveGame, startedAt: discordPresenceStartedAt(fallback, liveGame).toISOString() };
    }
    this.liveGame = liveGame;
    await this.updateActivity();
  }

  private async updateActivity(): Promise<void> {
    if (!this.client?.isConnected || !this.client.user) return;
    await this.client.user.setActivity(buildDiscordActivity(this.accountCount, this.selectedName, this.startedAt, this.rank, this.rankIconUrl, this.liveGame));
  }

  async disconnect(): Promise<void> {
    const active = this.client;
    this.client = undefined;
    if (active) await active.destroy().catch(() => undefined);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    await this.disconnect();
  }
}
