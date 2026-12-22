import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AppPreferences, RankHistoryPoint, RivalProfile, TrackedPlayer } from './types';

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'nebula',
  rivalsDataMode: 'rivalsvision',
  discordRichPresence: true, discordShowCount: true, discordSecondLine: '',
  quickSwitchShortcut: false,
  quickAccessShortcut: 'CommandOrControl+Shift+R',
  closeAction: 'ask',
  matchNotifications: true,
  gamingMode: true, backgroundMonitoring: false,
  skipLauncher: false,
  directLaunchReminder: true,
  autoUpdates: true,
  privacyMode: false,
  startupMode: 'off',
};

type StoreShape = {
  profiles: Record<string, RivalProfile>;
  library?: import('./types').LibraryLayout;
  hiddenAccounts?: string[];
  favoritePlayers?: Record<string, TrackedPlayer>;
  settings?: { preferences?: Partial<AppPreferences> };
  steamRoot?: string;
  rivalsVisionRollout?: 'pending' | 'complete';
};

export type ProfileCipher = {
  encrypt(text: string): Buffer;
  decrypt(bytes: Buffer): string;
};

export class ProfileStore {
  private protectedFile = false;
  private readonly file: string;
  private readonly preferencesBackup: string;
  private mutationQueue: Promise<void> = Promise.resolve();
  constructor(userData: string, private readonly cipher?: ProfileCipher) {
    this.file = path.join(userData, 'rival-shift.json');
    this.preferencesBackup = path.join(userData, 'rival-shift.preferences.bak.json');
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(operation, operation);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  isProtected() { return this.protectedFile; }

  async setProtected(enable: boolean) {
    return this.mutate(async () => {
      if (this.protectedFile === enable) return enable;
      const data = await this.read();
      await this.write(data, enable);
      this.protectedFile = enable;
      return enable;
    });
  }

  private async loadFile(): Promise<{ data: StoreShape; encrypted: boolean } | undefined> {
    const raw = await readFile(this.file, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (raw === undefined) return undefined;
    const encrypted = raw.startsWith('RIVALSHIFT-OS-1\n');
    if (encrypted && !this.cipher) throw new Error('Profile encryption is unavailable.');
    const text = encrypted ? this.cipher!.decrypt(Buffer.from(raw.slice(raw.indexOf('\n') + 1), 'base64')) : raw;
    const data = JSON.parse(text) as StoreShape;
    if (!data?.profiles || typeof data.profiles !== 'object' || Array.isArray(data.profiles)) {
      throw new Error('Invalid profile file. The original has been preserved.');
    }
    return { data, encrypted };
  }

  private async read(): Promise<StoreShape> {
    const loaded = await this.loadFile();
    if (!loaded && !this.protectedFile) return { profiles: {} };
    if (!loaded || loaded.encrypted !== this.protectedFile) throw new Error('Reopen Rival Shift to unlock profiles.');
    const { data } = loaded;
    for (const profile of Object.values(data.profiles ?? {})) {
      if (/performing security verification|just a moment/i.test(profile.inGameName)) {
        profile.inGameName = '';
        profile.status = 'linked';
        profile.error = undefined;
        profile.stats = undefined;
      }
    }
    return { ...data, profiles: data.profiles ?? {} };
  }

  private async write(data: StoreShape, protect = this.protectedFile): Promise<void> {
    let text = JSON.stringify(data, null, 2);
    if (protect) {
      if (!this.cipher) throw new Error('Profile encryption is unavailable.');
      const sealed = this.cipher.encrypt(text);
      if (!this.protectedFile && this.cipher.decrypt(sealed) !== text) throw new Error('Could not verify encryption.');
      text = 'RIVALSHIFT-OS-1\n' + sealed.toString('base64');
    }
    await mkdir(path.dirname(this.file), { recursive: true });
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await rename(temporary, this.file);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async profiles(): Promise<Record<string, RivalProfile>> { return (await this.read()).profiles; }
  async favoritePlayers(): Promise<TrackedPlayer[]> { return Object.values((await this.read()).favoritePlayers ?? {}); }
  path(): string { return this.file; }
  async get(steamId64: string): Promise<RivalProfile | undefined> { return (await this.read()).profiles[steamId64]; }
  async save(profile: RivalProfile): Promise<RivalProfile> {
    return this.mutate(async () => {
      const data = await this.read();
      const previous = data.profiles[profile.steamId64];
      const history = [...(previous?.rankHistory ?? profile.rankHistory ?? [])];
      if (profile.stats?.syncedAt && (!history.length || history.at(-1)?.at !== profile.stats.syncedAt)) {
        const point: RankHistoryPoint = {
          at: profile.stats.syncedAt,
          rank: profile.stats.rank,
          rankScore: profile.stats.rankScore,
          rankProgress: profile.stats.rankProgress,
          winRate: profile.stats.winRate,
          wins: profile.stats.wins,
          losses: profile.stats.losses,
          matches: profile.stats.matches,
        };
        const last = history.at(-1);
        if (!last || JSON.stringify({ ...last, at: '' }) !== JSON.stringify({ ...point, at: '' })) history.push(point);
      }
      const saved = { ...profile, rankHistory: history.slice(-120) };
      data.profiles[profile.steamId64] = saved;
      await this.write(data);
      return saved;
    });
  }
  async remove(steamId64: string): Promise<void> {
    return this.mutate(async () => {
      const data = await this.read();
      delete data.profiles[steamId64];
      await this.write(data);
    });
  }
  async libraryLayout() {
    return (await this.read()).library ?? { folders: [], order: [] };
  }

  async setLibraryLayout(layout: import('./types').LibraryLayout, rename?: import('./types').FolderRename) {
    if (!Array.isArray(layout?.folders) || !Array.isArray(layout.order) ||
        !layout.folders.every(folder => typeof folder?.name === 'string' && folder.name.trim() &&
          folder.name.length <= 128 && /^#[0-9a-f]{6}$/i.test(folder.color) && /^[a-z]+$/.test(folder.icon)) ||
        !layout.order.every(id => typeof id === 'string' && /^\d{15,20}$/.test(id)) ||
        new Set(layout.order).size !== layout.order.length ||
        new Set(layout.folders.map(folder => folder.name)).size !== layout.folders.length ||
        (rename !== undefined && (typeof rename?.from !== 'string' || !rename.from ||
          typeof rename.to !== 'string' || (rename.to && !layout.folders.some(folder => folder.name === rename.to))))) {
      throw new Error('Invalid account library layout.');
    }
    await this.mutate(async () => {
      const data = await this.read();
      data.library = layout;
      if (rename) for (const profile of Object.values(data.profiles)) {
        if (profile.group?.trim() === rename.from) profile.group = rename.to || undefined;
      }
      await this.write(data);
    });
  }

  async hiddenAccounts(): Promise<string[]> { return [...new Set((await this.read()).hiddenAccounts ?? [])]; }
  async hideAccount(steamId64: string): Promise<string[]> {
    return this.mutate(async () => {
      const data = await this.read();
      data.hiddenAccounts = [...new Set([...(data.hiddenAccounts ?? []), steamId64])];
      await this.write(data);
      return data.hiddenAccounts;
    });
  }
  async restoreHiddenAccounts(steamId64s?: string[]): Promise<string[]> {
    return this.mutate(async () => {
      const data = await this.read();
      const restore = steamId64s == null ? null : new Set(steamId64s.filter((id) => typeof id === 'string' && id.trim()));
      data.hiddenAccounts = restore == null
        ? []
        : [...new Set(data.hiddenAccounts ?? [])].filter((id) => !restore.has(id));
      await this.write(data);
      return data.hiddenAccounts;
    });
  }
  async saveFavoritePlayer(player: TrackedPlayer): Promise<TrackedPlayer[]> {
    return this.mutate(async () => {
      const data = await this.read();
      data.favoritePlayers = { ...(data.favoritePlayers ?? {}), [player.uid]: { ...player, favorite: true } };
      await this.write(data);
      return Object.values(data.favoritePlayers);
    });
  }
  async removeFavoritePlayer(uid: string): Promise<TrackedPlayer[]> {
    return this.mutate(async () => {
      const data = await this.read();
      data.favoritePlayers = { ...(data.favoritePlayers ?? {}) };
      delete data.favoritePlayers[uid];
      await this.write(data);
      return Object.values(data.favoritePlayers);
    });
  }
  async updateFavoritePlayers(players: TrackedPlayer[]): Promise<TrackedPlayer[]> {
    return this.mutate(async () => {
      const data = await this.read();
      const favorites = data.favoritePlayers ?? {};
      for (const player of players) {
        if (Object.hasOwn(favorites, player.uid)) favorites[player.uid] = { ...player, favorite: true };
      }
      data.favoritePlayers = favorites;
      await this.write(data);
      return Object.values(favorites);
    });
  }
  async migrateRivalsVision(): Promise<void> {
    return this.mutate(async () => {
      // Older releases had no version marker. Only an existing store gets the upgrade notice.
      const loaded = await this.loadFile();
      if (!loaded) return this.write({ profiles: {}, rivalsVisionRollout: 'complete' });
      const { data } = loaded;
      this.protectedFile = loaded.encrypted;
      if (data.rivalsVisionRollout) return;
      data.settings = {
        ...data.settings,
        preferences: { ...data.settings?.preferences, rivalsDataMode: 'rivalsvision' },
      };
      data.rivalsVisionRollout = 'pending';
      await this.write(data);
    });
  }

  async takeRivalsVisionNotice(): Promise<boolean> {
    return this.mutate(async () => {
      const data = await this.read();
      if (data.rivalsVisionRollout !== 'pending') return false;
      data.rivalsVisionRollout = 'complete';
      await this.write(data);
      return true;
    });
  }

  async preferences(): Promise<AppPreferences> {
    return { ...DEFAULT_PREFERENCES, ...(await this.read()).settings?.preferences };
  }
  async savePreferences(preferences: AppPreferences): Promise<AppPreferences> {
    return this.mutate(async () => {
      const data = await this.read();
      const previous = { ...DEFAULT_PREFERENCES, ...data.settings?.preferences };
      await mkdir(path.dirname(this.preferencesBackup), { recursive: true });
      await writeFile(this.preferencesBackup, JSON.stringify({ savedAt: new Date().toISOString(), preferences: previous }, null, 2), { encoding: 'utf8', mode: 0o600 });
      data.settings = { ...data.settings, preferences };
      await this.write(data);
      return preferences;
    });
  }
  async replaceProfiles(profiles: Record<string, RivalProfile>): Promise<Record<string, RivalProfile>> {
    return this.mutate(async () => {
      const data = await this.read();
      data.profiles = profiles;
      await this.write(data);
      return data.profiles;
    });
  }
}
