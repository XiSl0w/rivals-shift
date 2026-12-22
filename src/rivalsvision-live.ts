type ObjectData = Record<string, unknown>;

export type VisionHero = { name: string; image?: string; share?: number };
export type VisionRecentMatch = { outcome: 'win' | 'loss'; hero?: VisionHero; playedAt?: string };

export type VisionPlayer = {
  slot: string;
  name: string;
  tracked: boolean;
  hiddenName: boolean;
  avatar?: string;
  rank?: string;
  rankImage?: string;
  points?: number;
  pointsToNext?: number;
  wins?: number;
  losses?: number;
  winRate?: number;
  roles?: string;
  pool?: string;
  party?: { number: number; size: number };
  heroes: VisionHero[];
  recent: VisionRecentMatch[];
};

export type VisionTeam = { camp: number; label: string; side: 'ally' | 'enemy' | 'neutral'; players: VisionPlayer[] };

export type RivalsVisionLiveSnapshot = {
  uid: string;
  title?: string;
  detail?: string;
  state: string;
  capturedAt?: string;
  gameVersion?: string;
  game?: {
    id?: string;
    mode?: string;
    startedAt?: string;
    map?: string;
    mapImage?: string;
    mapMode?: string;
    teams: VisionTeam[];
  };
};

export function hasHiddenRivalsVisionNames(snapshot?: RivalsVisionLiveSnapshot | null): boolean {
  return Boolean(snapshot?.game?.teams.some((team) => team.players.some((player) => player.hiddenName)));
}

function object(value: unknown): ObjectData {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectData : {};
}

function rows(value: unknown): ObjectData[] {
  return Array.isArray(value) ? value.map(object) : [];
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function playerUid(value: unknown): string | undefined {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : text(value);
  return raw && /^\d+$/.test(raw) ? raw : undefined;
}

function time(value: unknown): string | undefined {
  const seconds = number(value);
  if (seconds == null) return undefined;
  const date = new Date(seconds * 1_000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function artwork(value: unknown): string | undefined {
  const path = text(value);
  if (!path) return undefined;
  try {
    const url = new URL(path, 'https://rivalsvision.com');
    if (url.origin === 'https://rivalsvision.com' && url.pathname.startsWith('/static/game/')) return url.href;
  } catch { /* Unrecognized artwork is optional. */ }
}

function hero(value: unknown, share?: unknown): VisionHero | undefined {
  const entry = object(value);
  const name = text(entry.name);
  return name ? { name, image: artwork(entry.image), share: number(share) } : undefined;
}

function rosterIdentity(row: ObjectData) {
  const name = text(row.name);
  const placeholder = Boolean(name && /^\*+\s*\d*$/.test(name));
  // RivalsVision keeps the in-game name_hidden flag after publishing a replay name.
  const publishedReplayName = row.hidden === false && row.name_source === 'replay' && Boolean(name) && !placeholder;
  const hiddenName = row.hidden === true || placeholder || (row.name_hidden === true && !publishedReplayName);
  return { publicName: hiddenName ? undefined : name, hiddenName };
}

function partyId(value: unknown): string | undefined {
  const id = playerUid(value) ?? text(value);
  return id && id !== '0' && id !== '-1' ? id : undefined;
}

function recentMatch(row: ObjectData): VisionRecentMatch[] {
  const result = row.is_win;
  const outcome = result === 1 || result === true ? 'win' : result === 0 || result === false ? 'loss' : undefined;
  return outcome ? [{ outcome, hero: hero(row.entity), playedAt: time(row.played_at) }] : [];
}

function player(row: ObjectData, uid: string, index: number, party?: VisionPlayer['party']): VisionPlayer {
  const rank = object(row.rank);
  const record = object(row.record);
  const { publicName, hiddenName } = rosterIdentity(row);
  return {
    slot: `${number(row.slot) ?? index}:${index}`,
    name: publicName ?? (hiddenName ? 'Hidden player' : 'Name unavailable'),
    hiddenName,
    avatar: publicName ? artwork(row.icon) : undefined,
    tracked: Boolean(publicName && playerUid(row.uid) === uid),
    rank: text(rank.name), rankImage: artwork(rank.image), points: number(rank.points), pointsToNext: number(rank.points_to_next),
    wins: number(record.wins), losses: number(record.losses), winRate: number(record.win_rate),
    roles: text(object(row.role_read).label) ?? text(object(row.role_profile).label) ?? text(row.recent_role),
    pool: text(object(row.pool).label),
    party,
    heroes: rows(row.heroes).flatMap((row) => hero(row.entity, row.share) ?? []),
    recent: rows(row.recent).flatMap(recentMatch),
  };
}

export function parseRivalsVisionLiveSnapshot(input: unknown, expectedUid?: string): RivalsVisionLiveSnapshot {
  const root = object(input);
  if (root.truncated) throw new Error('This file contains a shortened capture. Import the complete RivalsVision snapshot.');
  const data = Object.hasOwn(root, 'data') ? object(root.data) : root;
  const uid = playerUid(data.uid);
  const state = text(data.state);
  if (!uid || !state) throw new Error('Choose a RivalsVision live snapshot JSON file.');
  if (expectedUid && uid !== expectedUid) throw new Error('This snapshot belongs to a different player. Enter its UID before importing.');
  if (data.game_unchanged === true && !data.game) throw new Error('Import the full RivalsVision snapshot containing the lobby roster.');

  const snapshot: RivalsVisionLiveSnapshot = { uid, state, title: text(data.title), detail: text(data.detail), capturedAt: time(data.status_at), gameVersion: text(data.game_version) };
  const game = object(data.game);
  const roster = rows(game.players);
  if (state !== 'ready') return snapshot;
  if (!roster.length) throw new Error('The snapshot is missing the RivalsVision roster.');

  const perspective = number(game.perspective_camp);
  const grouped = new Map<number, Array<{ entry: ObjectData; index: number; partyId?: string }>>();
  roster.forEach((entry, index) => {
    const camp = number(entry.camp);
    if (camp == null) return;
    const team = grouped.get(camp) ?? [];
    team.push({ entry, index, partyId: partyId(entry.party_id) });
    grouped.set(camp, team);
  });
  if (!grouped.size) throw new Error('The snapshot is missing team assignments.');
  const havePerspective = perspective != null && grouped.has(perspective);
  const teams = [...grouped.entries()].sort(([a], [b]) => Number(b === perspective) - Number(a === perspective) || a - b);
  const map = object(game.map);
  let nextParty = 1;
  return {
    ...snapshot,
    capturedAt: time(game.updated_at) ?? time(game.fetched_at) ?? snapshot.capturedAt,
    game: {
      startedAt: time(game.start_time ?? game.started_at ?? game.battle_start_time),
      id: text(game.battle_id), mode: text(game.mode), map: text(map.name), mapImage: artwork(object(map.images)['1280']) ?? artwork(map.image), mapMode: text(map.mode),
      teams: teams.map(([camp, roster]) => {
        const counts = new Map<string, number>();
        for (const { partyId } of roster) {
          if (partyId) counts.set(partyId, (counts.get(partyId) ?? 0) + 1);
        }
        const parties = new Map<string, VisionPlayer['party']>();
        for (const [id, size] of counts) {
          if (size > 1) parties.set(id, { number: nextParty++, size });
        }
        const players = roster.map(({ entry, index, partyId }) => player(entry, uid, index, partyId ? parties.get(partyId) : undefined));
        if (!havePerspective) return { camp, players, label: `Team ${camp}`, side: 'neutral' };
        return camp === perspective
          ? { camp, players, label: 'Tracked team', side: 'ally' }
          : { camp, players, label: 'Opponents', side: 'enemy' };
      }),
    },
  };
}

export function parseRivalsVisionLiveUpdate(input: unknown, uid: string, previous: RivalsVisionLiveSnapshot | null) {
  const data = object(input);
  const retryAfterMs = Math.max(0, (number(data.retry_after) ?? 0) * 1_000);
  if (data.game_unchanged === true && !data.game) {
    const version = text(data.game_version);
    if (playerUid(data.uid) !== uid || previous?.uid !== uid || !previous.game || (version && version !== previous.gameVersion)) {
      throw new Error('RivalsVision returned an unchanged response without the matching lobby.');
    }
    return { snapshot: previous, retryAfterMs };
  }
  return { snapshot: parseRivalsVisionLiveSnapshot(input, uid), retryAfterMs };
}
