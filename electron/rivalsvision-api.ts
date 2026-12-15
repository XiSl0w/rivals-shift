import { buildPlayerProfileUrl } from './data-sources';
import { liveRankScore, rankName, rankProgress } from './rivals-data-api';
import type { HeroProficiency, MatchSummary, PlayerPresence, RivalProfile, TrackedPlayer } from './types';

const ORIGIN = 'https://rivalsvision.com';
const RANK_LEVELS = new Map(Array.from({ length: 23 }, (_, index) => [rankName(index + 1).toLowerCase(), index + 1]));
const PRESENCE_LABELS = {
  online: 'Online', 'in-team': 'In team', 'in-game': 'In game', away: 'Away', offline: 'Offline', unknown: 'Status unavailable',
} satisfies Record<PlayerPresence, string>;

type JsonObject = Record<string, unknown>;
type ProfileFetcher = (url: string, init: RequestInit) => Promise<Response>;

function object(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

function rows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.map(object) : [];
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function number(value: unknown): number | undefined {
  const result = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof result === 'number' && Number.isFinite(result) ? result : undefined;
}

function assetUrl(value: unknown): string | undefined {
  const asset = text(value);
  if (!asset) return undefined;
  try {
    const url = new URL(asset, ORIGIN);
    if (url.origin === ORIGIN && url.pathname.startsWith('/static/game/')) return url.href;
  } catch { /* Ignore invalid artwork URLs. */ }
}

function peakCandidate(rank: JsonObject, levelValue: unknown, scoreValue: unknown) {
  const name = text(rank.name);
  const normalized = name?.replace(/\bI{1,3}$/i, (division) => String(division.length)).toLowerCase();
  const namedLevel = normalized ? RANK_LEVELS.get(normalized) : undefined;
  const level = number(levelValue) ?? namedLevel;
  if (level == null || !Number.isInteger(level) || level < 1) return [];
  return [{ level, name: name && namedLevel === level ? name : rankName(level), score: number(scoreValue), iconUrl: assetUrl(rank.image) }];
}

function overallPeak(summary: JsonObject, competitive: JsonObject) {
  // Career placements and observed season peaks are both embedded in the public profile.
  const placements = rows(competitive.seasons).flatMap((season) => peakCandidate(object(season.peak), season.peak_level, season.peak_score));
  const observed = rows(summary.seasons).flatMap((season) => {
    const peak = object(season.peak);
    return peakCandidate(object(peak.rank), peak.level, peak.score);
  });
  return [...placements, ...observed].sort((a, b) => b.level - a.level || (b.score ?? -Infinity) - (a.score ?? -Infinity))[0];
}

function winRate(wins?: number, matches?: number): number | undefined {
  if (wins != null && matches && matches > 0) return Math.round(wins * 1000 / matches) / 10;
}

function matchSummary(match: JsonObject, now: number): MatchSummary {
  const player = object(match.player);
  const hero = object(player.hero_entity);
  const map = object(match.map);
  const stats = object(player.stats);
  const seconds = number(match.played_at);
  const date = new Date((seconds ?? NaN) * 1000);
  const playedAt = Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
  const minutes = playedAt ? Math.max(0, Math.floor((now - date.getTime()) / 60_000)) : undefined;
  const timeAgo = minutes == null ? '' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
  const camp = number(player.camp);
  const scores = object(match.score);
  const ours = camp === 0 || camp === 1 ? number(scores[String(camp)]) : undefined;
  const theirs = camp === 0 || camp === 1 ? number(scores[String(1 - camp)]) : undefined;
  const outcome = text(player.outcome);
  const kills = number(stats.kills);
  const deaths = number(stats.deaths);
  const assists = number(stats.assists);
  const score = number(player.rank_score);
  return {
    matchId: text(match.match_uid),
    mode: text(match.mode_name) ?? 'Match',
    timeAgo,
    playedAt,
    result: outcome === 'win' || outcome === 'loss' || outcome === 'draw' ? outcome : undefined,
    score: ours != null && theirs != null ? `${ours}:${theirs}` : undefined,
    scoreChange: number(player.rank_delta),
    hero: text(hero.name),
    heroIconUrl: assetUrl(hero.image),
    rank: text(object(player.rank).name),
    rankScore: score,
    rankProgress: rankProgress(score, number(player.rank_level)),
    kills,
    deaths,
    assists,
    kda: deaths && kills != null && assists != null ? Math.round((kills + assists) * 100 / deaths) / 100 : undefined,
    placement: text(player.award),
    placementRank: number(object(player.performance).placement),
    map: text(map.name),
    mapMode: text(map.mode),
    season: number(text(match.scope)?.match(/-s(\d+)$/)?.[1]),
  };
}

function normalizeProfile(html: string, uid: string, now = Date.now()) {
  // The public profile ships these JSON snapshots inside its HTML response.
  const embedded = html.match(/<script\b(?=[^>]*\s+id=["']vision-boot["'])[^>]*>([\s\S]*?)<\/script\s*>/i)?.[1];
  let page: JsonObject;
  try { page = object(embedded && JSON.parse(embedded)); }
  catch { throw new Error('RivalsVision returned unreadable profile data.'); }

  const profileKey = `/api/players/${uid}`;
  const reads = object(page.reads);
  const summary = object(reads[`${profileKey}/summary`]);
  const player = object(summary.player);
  const name = text(player.name);
  if (String(player.uid) !== uid || !name) throw new Error('RivalsVision did not return a public profile for this UID.');
  if (summary.private_view && summary.private_view !== 'everyone') throw new Error('This RivalsVision profile is private.');

  const matchesKey = Object.keys(reads).find((key) => key.startsWith(`${profileKey}/matches?`));
  const history = object(matchesKey ? reads[matchesKey] : reads[`${profileKey}/matches`]);
  const historyPrivate = Boolean(history.private_view && history.private_view !== 'everyone');
  const recentMatches = historyPrivate ? [] : rows(history.items)
    .filter((match) => String(object(match.player).uid) === uid)
    .sort((a, b) => (number(b.played_at) ?? 0) - (number(a.played_at) ?? 0));

  const season = object(summary.season);
  const competitive = object(summary.current_competitive);
  const placements = object(competitive.value);
  const current = !competitive.scope_id || competitive.scope_id === summary.live_scope ? placements : {};
  const observation = object(summary.rank);
  const observedRank = object(observation.observed);
  const observedAt = number(observation.observed_at);
  const preferObserved = observedAt != null && observedAt > (number(competitive.fetched_at) ?? 0);
  const rankedMatch = recentMatches.find((match) => match.scope === summary.live_scope && observedAt != null && number(match.played_at) === observedAt);
  const rankedPlayer = object(rankedMatch?.player);
  const observedName = text(observedRank.name);
  const currentName = text(current.name);
  const rank = preferObserved ? observedName ?? currentName : currentName ?? observedName;
  const observedScore = number(rankedPlayer.rank_score);
  const useObservedScore = (preferObserved || !currentName) && observedScore != null;
  const rankScore = useObservedScore ? observedScore : rank === currentName ? number(current.score) : undefined;
  const progress = useObservedScore ? rankProgress(rankScore, number(rankedPlayer.rank_level)) : rank === currentName ? number(current.points) : undefined;
  const rankArt = rank === observedName ? assetUrl(observedRank.image) : undefined;
  const peak = overallPeak(summary, placements);

  const matches = number(season.matches);
  const wins = number(season.wins);
  const heroes = rows(summary.heroes).flatMap((row) => {
    const entity = object(row.entity);
    const name = text(entity.name);
    const matches = number(row.matches);
    const wins = number(row.wins);
    return name ? [{ name, iconUrl: assetUrl(entity.image), matches, wins, losses: number(row.losses), winRate: winRate(wins, matches), kda: number(row.kda) }] : [];
  });
  const catalog = new Map(rows(object(page.catalog).heroes).map((hero) => [text(hero.id), hero]));
  const proficiency: HeroProficiency[] = rows(object(summary.proficiency).heroes).flatMap((row) => {
    const hero = catalog.get(text(row.hero_id));
    const name = text(hero?.name);
    return name ? [{ name, iconUrl: assetUrl(hero?.image), level: number(row.level), tier: text(row.tier) }] : [];
  }).sort((a, b) => (b.level ?? 0) - (a.level ?? 0));

  const presenceSnapshot = object(summary.presence);
  const presenceValue = object(presenceSnapshot.value);
  const reportedStatus = text(presenceValue.status)?.toLowerCase().replaceAll('_', '-');
  const expiresAt = number(presenceSnapshot.expires_at);
  const statusFresh = presenceSnapshot.state === 'fresh' && (expiresAt == null || expiresAt * 1000 > now);
  const presence: PlayerPresence = statusFresh && reportedStatus && Object.hasOwn(PRESENCE_LABELS, reportedStatus)
    ? reportedStatus as PlayerPresence : 'unknown';
  const presenceText = PRESENCE_LABELS[presence];
  const stats = {
    level: number(player.level),
    rank,
    rankScore,
    rankProgress: progress,
    rankProgressMax: progress != null ? 100 : undefined,
    rankIconUrl: rankArt,
    rankIconRemoteUrl: rankArt,
    peakRank: peak?.name,
    peakRankScore: liveRankScore(peak?.score, peak?.level),
    peakRankIconUrl: peak?.iconUrl,
    wins,
    losses: number(season.losses),
    matches,
    winRate: winRate(wins, matches),
    profileIconUrl: assetUrl(player.icon),
    heroes: heroes.slice(0, 6).map((hero) => hero.name),
    heroStats: heroes,
    heroIcons: Object.fromEntries([...heroes, ...proficiency].flatMap(({ name, iconUrl }) => iconUrl ? [[name, iconUrl]] : [])),
    proficiency,
    matchHistory: recentMatches.map((match) => matchSummary(match, now)),
    matchHistoryVisible: historyPrivate ? false : Array.isArray(history.items) ? true : undefined,
    onlineText: presence === 'unknown' ? undefined : presenceText,
    syncedAt: new Date(now).toISOString(),
    source: 'RivalsVision public profile',
  } satisfies NonNullable<RivalProfile['stats']>;
  return { name, stats, presence, presenceText };
}

export class RivalsVisionApi {
  constructor(private readonly fetcher: ProfileFetcher) {}

  private async readProfile(uid: string, signal?: AbortSignal) {
    if (!/^\d+$/.test(uid)) throw new Error('Add a valid Marvel Rivals UID to use RivalsVision.');
    const timeout = AbortSignal.timeout(15_000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    let html: string;
    try {
      response = await this.fetcher(buildPlayerProfileUrl(uid, 'rivalsvision'), {
        headers: { Accept: 'text/html' }, credentials: 'omit', redirect: 'error', signal: deadline,
      });
      html = response.ok ? await response.text() : '';
    } catch {
      if (deadline.aborted) throw new Error('The RivalsVision profile request timed out.');
      throw new Error('Could not reach RivalsVision.');
    }
    if (response.status === 404) throw new Error(`RivalsVision could not find player ${uid}.`);
    if (response.status === 403) throw new Error('RivalsVision denied access to this public profile.');
    if (response.status === 429) throw new Error('RivalsVision is rate limiting profile requests. Try again shortly.');
    if (!response.ok) throw new Error(`RivalsVision returned HTTP ${response.status}.`);
    return normalizeProfile(html, uid);
  }

  async refresh(profile: RivalProfile, signal?: AbortSignal): Promise<RivalProfile> {
    const uid = profile.uid.trim();
    const { name, stats } = await this.readProfile(uid, signal);
    return {
      ...profile,
      uid,
      inGameName: profile.inGameName || name,
      updatedAt: stats.syncedAt,
      status: 'synced',
      error: undefined,
      refreshNotice: undefined,
      refreshMessage: undefined,
      stats,
    };
  }

  async trackedPlayer(uid: string, favorite = false): Promise<TrackedPlayer> {
    const { name, stats, presence, presenceText } = await this.readProfile(uid);
    return {
      uid, name, iconUrl: stats.profileIconUrl, level: stats.level, rank: stats.rank,
      rankScore: stats.rankScore, rankProgress: stats.rankProgress, presence, presenceText,
      lastSeenAt: null, favorite, updatedAt: stats.syncedAt,
    };
  }
}
