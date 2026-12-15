import type { VisionHero, VisionPlayer, VisionTeam } from './rivalsvision-live';

type BanEvidence = {
  side: 'enemy' | 'friendly';
  name?: string;
  reportedShare?: number;
  heroMatches: number;
  heroWins: number;
  recentMatches: number;
};

export type VisionBan = { hero: VisionHero; evidence: BanEvidence[] };

type PlayerPick = {
  hero: VisionHero;
  share: number;
  score: number;
  protectsMain: boolean;
  evidence: BanEvidence;
};

const heroKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function playerPicks(player: VisionPlayer, side: BanEvidence['side']): Map<string, PlayerPick> {
  const picks = new Map<string, { hero: VisionHero; reportedShare?: number; matches: number; wins: number }>();
  for (const hero of player.heroes) {
    const key = heroKey(hero.name);
    if (!key) continue;
    const share = hero.share;
    if (share == null || !Number.isFinite(share) || share <= 0 || share > 1) continue;
    if (share > (picks.get(key)?.reportedShare ?? 0)) {
      picks.set(key, { hero, reportedShare: share, matches: 0, wins: 0 });
    }
  }

  let recentMatches = 0;
  let recentWins = 0;
  for (const match of player.recent.slice(0, 10)) {
    if (!match.hero) continue;
    const key = heroKey(match.hero.name);
    if (!key) continue;
    const pick = picks.get(key) ?? { hero: match.hero, matches: 0, wins: 0 };
    if (!pick.hero.image && match.hero.image) pick.hero = match.hero;
    pick.matches += 1;
    recentMatches += 1;
    if (match.outcome === 'win') {
      pick.wins += 1;
      recentWins += 1;
    }
    picks.set(key, pick);
  }

  const result = new Map<string, PlayerPick>();
  for (const [key, { hero, reportedShare, matches, wins }] of picks) {
    // Short match histories can refine a reported pool. They need repeat
    // picks to establish a preference on their own.
    if (reportedShare === undefined && (matches < 2 || recentMatches < 4)) continue;
    const recentWeight = recentMatches / (recentMatches + 20);
    const share = reportedShare === undefined
      ? matches / (recentMatches + 4)
      : reportedShare * (1 - recentWeight) + matches / (recentMatches + 20);
    const otherMatches = recentMatches - matches;
    // Shrink the record toward even. A frequently played hero with sustained
    // losses is a lower priority than an equally common, successful pick.
    const onHero = (wins + 3) / (matches + 6);
    let form = 1.35 * (onHero - 0.5);
    if (matches >= 3 && otherMatches >= 3) {
      const onOthers = (recentWins - wins + 3) / (otherMatches + 6);
      form += 0.55 * (onHero - onOthers);
    }
    const score = share * (0.75 + 0.25 * share) * (1 + form);
    const mainThreshold = player.tracked ? 0.35 : 0.45;
    const recentMain = recentMatches >= 6 && matches / recentMatches >= mainThreshold;
    result.set(key, {
      hero: { name: hero.name, image: hero.image },
      share,
      score,
      protectsMain: side === 'friendly' && (recentMain || (reportedShare ?? 0) >= mainThreshold),
      evidence: {
        side,
        name: player.hiddenName ? undefined : player.name,
        reportedShare,
        heroMatches: matches,
        heroWins: wins,
        recentMatches,
      },
    });
  }
  return result;
}

function teamReliance(picks: PlayerPick[]) {
  // One player can pick the hero at a time. Extra players with the same
  // preference add some risk without each counting as another full pick.
  const [primary, ...remaining] = picks;
  return (primary?.score ?? 0) + 0.3 * remaining.reduce((sum, pick) => sum + pick.score, 0);
}

export function suggestRivalsVisionBans(teams: VisionTeam[]) {
  const allies = teams.find((team) => team.side === 'ally')?.players;
  const opponents = teams.find((team) => team.side === 'enemy')?.players;
  if (!allies?.length || !opponents?.length) return null;

  const own = allies.map((player) => playerPicks(player, 'friendly')).filter((picks) => picks.size);
  const enemy = opponents.map((player) => playerPicks(player, 'enemy')).filter((picks) => picks.size);
  const keys = new Set([...enemy, ...own].flatMap((picks) => [...picks.keys()]));
  const suggested: Array<VisionBan & { score: number }> = [];
  const caution: Array<VisionBan & { score: number }> = [];

  for (const key of keys) {
    const findPicks = (roster: Map<string, PlayerPick>[]) => roster
      .flatMap((picks) => picks.get(key) ?? []).sort((a, b) => b.score - a.score);
    const threats = findPicks(enemy);
    const costs = findPicks(own);
    const enemyReliance = teamReliance(threats);
    const allyReliance = teamReliance(costs);
    const advantage = enemyReliance - allyReliance;
    const hero = (threats[0] ?? costs[0]).hero;
    const show = (picks: PlayerPick[]) => picks.filter((pick, index) => index === 0 || pick.share >= 0.12 || pick.protectsMain);
    const evidence = [...show(threats), ...show(costs)].map((pick) => pick.evidence);

    if (costs.some((pick) => pick.protectsMain) || (allyReliance >= 0.25 && allyReliance >= enemyReliance * 0.65)) {
      caution.push({ hero, evidence, score: allyReliance });
    } else if (enemyReliance >= 0.22 && advantage >= 0.16) {
      suggested.push({ hero, evidence, score: advantage });
    }
  }

  const best = (items: typeof suggested): VisionBan[] => items
    .sort((a, b) => b.score - a.score || a.hero.name.localeCompare(b.hero.name))
    .slice(0, 4)
    .map(({ hero, evidence }) => ({ hero, evidence }));
  return {
    suggested: best(suggested),
    caution: best(caution),
    ownRead: own.length,
    ownTotal: allies.length,
    enemyRead: enemy.length,
    enemyTotal: opponents.length,
  };
}
