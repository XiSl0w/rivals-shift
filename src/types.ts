import type { PlayerProfileSource, RivalsVisionLiveReply } from '../electron/data-sources';

export type SteamAccount = {
  steamId64: string;
  accountName: string;
  personaName: string;
  avatarUrl?: string;
  lastLogin: string | null;
  currentSession: boolean;
  remembered: boolean;
};

export type RivalsDataMode = 'extension' | 'api' | 'rivalsvision';

export type PlayerPresence = 'online' | 'in-team' | 'in-game' | 'away' | 'offline' | 'unknown';

export type TrackedPlayer = {
  uid: string;
  name: string;
  iconUrl?: string;
  level?: number;
  rank?: string;
  rankScore?: number;
  rankProgress?: number;
  presence: PlayerPresence;
  presenceText: string;
  lastSeenAt: string | null;
  favorite: boolean;
  updatedAt: string;
};

export type TopSniperPlayer = TrackedPlayer & {
  leaderboardPosition: number;
  statusSinceAt?: string;
  wins?: number;
  losses?: number;
  winRate?: number;
};

export type HeroPerformance = {
  name: string;
  iconUrl?: string;
  kda?: number;
  winRate?: number;
  wins?: number;
  losses?: number;
  matches?: number;
};

export type HeroProficiency = {
  name: string;
  iconUrl?: string;
  tier?: string;
  tierIconUrl?: string;
  level?: number;
};

export type PlayerSkin = {
  id?: string;
  name: string;
  hero?: string;
  iconUrl?: string;
  rarity?: string;
  value?: number;
  category?: string;
  source?: string;
  equipped?: boolean;
};

export type MatchSummary = {
  matchId?: string;
  mode: string;
  timeAgo: string;
  playedAt?: string;
  result?: 'win' | 'loss' | 'draw';
  score?: string;
  scoreChange?: number;
  hero?: string;
  heroIconUrl?: string;
  rank?: string;
  rankScore?: number;
  rankProgress?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  kda?: number;
  placement?: string;
  map?: string;
  mapId?: number;
  mapMode?: string;
  season?: number;
  platform?: string;
  placementRank?: number;
};

export type PlayerPunishment = {
  kind: 'chat' | 'login' | 'rank';
  label: string;
  active: boolean;
  expired?: boolean;
  reason?: string;
  startsAt?: string | null;
  expiresAt?: string | null;
  details?: string[];
};

export type PlayerNameHistoryEntry = { name: string; firstSeenAt: string | null };

export type FrequentTeammate = {
  uid: string;
  name: string;
  iconUrl?: string;
  matches?: number;
  wins?: number;
  losses?: number;
  winRate?: number;
};

export type SharedCrosshair = { code: string; uses?: number };

export type RankHistoryPoint = {
  at: string;
  rank?: string;
  rankScore?: number;
  rankProgress?: number;
  winRate?: number;
  wins?: number;
  losses?: number;
  matches?: number;
};

export type LiveMatchHero = { name: string; iconUrl?: string };

export type LiveMatchHeroStat = LiveMatchHero & {
  matches?: number;
  winRate?: number;
};

export type LiveMatchProficiency = LiveMatchHero & {
  level?: number;
};

export type LiveMatchRecentResult = LiveMatchHero & {
  result: 'win' | 'loss' | 'draw';
  rankChange?: number;
};

export type LiveMatchPlayer = {
  uid: string;
  name: string;
  avatarUrl?: string;
  rank?: string;
  rankScore?: number;
  rankIconUrl?: string;
  peakRank?: string;
  peakRankScore?: number;
  peakRankIconUrl?: string;
  wins?: number;
  losses?: number;
  winRate?: number;
  inParty?: boolean;
  heroes: LiveMatchHero[];
  detailSeason?: string;
  heroStats?: LiveMatchHeroStat[];
  proficiency?: LiveMatchProficiency[];
  recentResults?: LiveMatchRecentResult[];
};

export type LiveMatchTeam = {
  name: string;
  averageRankScore?: number;
  projectedChange?: number;
  players: LiveMatchPlayer[];
};

export type LiveMatchSnapshot = {
  map?: string;
  status: 'in-game' | 'offline';
  checkedAt: string;
  playerName?: string;
  mode?: string;
  elapsed?: string;
  teams: LiveMatchTeam[];
  refreshCycles?: number;
};

export type DiscordLivePresence = {
  points?: number;
  map?: string;
  startedAt?: string;
  matchId?: string;
  hideCount?: boolean;
  customLine?: string;
  status: 'idle' | 'checking' | 'in-game' | 'offline';
  playerName?: string;
  mode?: string;
  elapsed?: string;
  checkedAt?: string;
};

export type AppPrompt = {
  id: string;
  type: 'close' | 'duplicate';
};

export type AppPreferences = {
  theme: 'nebula' | 'tide' | 'ember' | 'verdant';
  rivalsDataMode: RivalsDataMode;
  discordRichPresence: boolean;
  discordShowCount: boolean;
  discordSecondLine: string;
  quickSwitchShortcut: boolean;
  quickAccessShortcut: string;
  closeAction: 'ask' | 'tray' | 'quit';
  matchNotifications: boolean;
  gamingMode: boolean;
  backgroundMonitoring: boolean;
  skipLauncher: boolean;
  directLaunchReminder: boolean;
  autoUpdates: boolean;
  privacyMode: boolean;
  startupMode: 'window' | 'tray' | 'off';
};

export type AppUpdateStatus = {
  enabled: boolean;
  configured: boolean;
  state: 'disabled' | 'unconfigured' | 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  currentVersion: string;
  availableVersion?: string;
  progress?: number;
  message: string;
};

export type RivalProfile = {
  steamId64: string;
  uid: string;
  inGameName: string;
  note: string;
  favorite: boolean;
  group?: string;
  updatedAt: string | null;
  status: 'unlinked' | 'linked' | 'synced' | 'error';
  error?: string;
  refreshNotice?: 'cached';
  refreshMessage?: string;
  rankHistory?: RankHistoryPoint[];
  stats?: {
    level?: number;
    rank?: string;
    rankScore?: number;
    rankProgress?: number;
    rankProgressMax?: number;
    peakRank?: string;
    peakRankScore?: number;
    peakRankIconUrl?: string;
    leaderboardRank?: string;
    winRate?: number;
    wins?: number;
    losses?: number;
    matches?: number;
    kd?: number;
    heroes?: string[];
    heroIcons?: Record<string, string>;
    heroStats?: HeroPerformance[];
    proficiency?: HeroProficiency[];
    skins?: PlayerSkin[];
    skinInventoryValue?: number;
    eventSkinsOwned?: number;
    eventSkinsTotal?: number;
    matchHistory?: MatchSummary[];
    punishments?: PlayerPunishment[];
    nameHistory?: PlayerNameHistoryEntry[];
    teammates?: FrequentTeammate[];
    crosshairs?: SharedCrosshair[];
    factionName?: string;
    matchHistoryVisible?: boolean;
    lastSeenAt?: string | null;
    profileIconUrl?: string;
    rankIconUrl?: string;
    rankIconRemoteUrl?: string;
    onlineText?: string;
    syncedAt?: string;
    source?: string;
  };
};

export type SteamSnapshot = {
  steamRoot: string | null;
  accounts: SteamAccount[];
  platform: string;
  error?: string;
};

export type DiscordStatus = {
  enabled: boolean;
  clientId: string;
  state: 'disabled' | 'connecting' | 'connected' | 'error';
  message: string;
};

export type LauncherSkipStatus = {
  available: boolean;
  enabled: boolean;
  launchRecordPath?: string;
  message: string;
};

export type RivalsDataExtensionStatus = {
  connected: boolean;
  lastSeen: string | null;
  extensionPath: string;
  pendingJobs: number;
  message: string;
};

export type RivalShiftApi = {
  getZoomFactor(): number;
  setZoomFactor(factor: number): void;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<boolean>;
  closeWindow(): Promise<void>;
  isWindowMaximized(): Promise<boolean>;
  onWindowMaximized(listener: (maximized: boolean) => void): () => void;
  listAccounts(): Promise<SteamSnapshot>;
  openSteamLogin(): Promise<void>;
  onGameRunning(listener: (running: boolean) => void): () => void;
  performanceMetrics?(): Promise<{ cpu: number; memoryMiB: number; processes: number }>;
  isGameRunning(): Promise<boolean>;
  launchCurrentGame(): Promise<void>;
  switchAccount(steamId64: string, launchGame?: boolean): Promise<{ ok: true; accountName: string }>;
  getLibraryLayout(): Promise<LibraryLayout>;
  setLibraryLayout(layout: LibraryLayout, rename?: FolderRename): Promise<void>;
  getProfiles(): Promise<Record<string, RivalProfile>>;
  getProfileProtection?(): Promise<boolean>;
  setProfileProtection?(enable: boolean): Promise<boolean>;
  getStoragePath(): Promise<string>;
  saveProfile(profile: RivalProfile): Promise<RivalProfile>;
  removeProfile(steamId64: string): Promise<void>;
  getHiddenAccounts(): Promise<string[]>;
  hideAccount(steamId64: string): Promise<string[]>;
  restoreHiddenAccounts(steamId64s: string[]): Promise<string[]>;
  openPlayerProfile(uid: string, source?: PlayerProfileSource): Promise<void>;
  openDiscordInvite(): Promise<void>;
  copyText(text: string): Promise<void>;
  syncProfile(steamId64: string, scope?: 'summary' | 'full'): Promise<RivalProfile>;
  refreshAllProfiles(): Promise<Record<string, RivalProfile>>;
  searchRivalsDataPlayers(query: string): Promise<TrackedPlayer[]>;
  getTopSnipers(): Promise<TopSniperPlayer[]>;
  getFavoritePlayers(): Promise<TrackedPlayer[]>;
  saveFavoritePlayer(player: TrackedPlayer): Promise<TrackedPlayer[]>;
  removeFavoritePlayer(uid: string): Promise<TrackedPlayer[]>;
  refreshFavoritePlayers(): Promise<TrackedPlayer[]>;
  refreshPostMatchPlayers(players: Array<Pick<TrackedPlayer, 'uid' | 'name'>>): Promise<TrackedPlayer[]>;
  checkLiveMatch(steamId64: string, forceRefresh?: boolean): Promise<LiveMatchSnapshot>;
  restartLiveMatch(steamId64: string): Promise<LiveMatchSnapshot>;
  checkRivalsVisionLive?(steamId64: string): Promise<RivalsVisionLiveReply>;
  stopRivalsVisionLive?(uid: string): Promise<void>;
  takeRivalsVisionNotice(): Promise<boolean>;
  getPreferences(): Promise<AppPreferences>;
  setPreference<K extends keyof AppPreferences>(key: K, value: AppPreferences[K]): Promise<AppPreferences>;
  getUpdateStatus(): Promise<AppUpdateStatus>;
  checkForUpdates(): Promise<AppUpdateStatus>;
  installUpdate(): Promise<void>;
  exportProfiles(passphrase: string): Promise<{ canceled: boolean; path?: string }>;
  importProfiles(passphrase: string): Promise<{ canceled: boolean; count: number; profiles: Record<string, RivalProfile> }>;
  getRivalsDataExtensionStatus(): Promise<RivalsDataExtensionStatus>;
  openRivalsDataExtensionFolder(): Promise<void>;
  getLauncherSkipStatus(): Promise<LauncherSkipStatus>;
  setLauncherSkip(enabled: boolean): Promise<LauncherSkipStatus>;
  getDiscordStatus(): Promise<DiscordStatus>;
  reconnectDiscord(): Promise<DiscordStatus>;
  updateDiscordPresence(accountCount: number, selectedName: string, rank: string, rankIconUrl: string, liveGame?: DiscordLivePresence): Promise<void>;
  respondToAppPrompt(id: string, choice: 'tray' | 'quit' | 'keep' | 'restart', remember?: boolean): Promise<void>;
  onDiscordStatus(listener: (status: DiscordStatus) => void): () => void;
  onQuickAccess(listener: () => void): () => void;
  onPreferencesChanged(listener: (preferences: AppPreferences) => void): () => void;
  onUpdateStatus(listener: (status: AppUpdateStatus) => void): () => void;
  onGameLaunchReminder(listener: (message: string) => void): () => void;
  onAppPrompt(listener: (prompt: AppPrompt) => void): () => void;
};

export type AccountFolder = { name: string; color: string; icon: string };
export type LibraryLayout = { folders: AccountFolder[]; order: string[] };
export type FolderRename = { from: string; to: string };
