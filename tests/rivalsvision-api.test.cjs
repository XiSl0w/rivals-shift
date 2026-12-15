const test = require('node:test');
const assert = require('node:assert/strict');
const { RivalsVisionApi } = require('../dist-electron/rivalsvision-api.js');

const uid = '123456789';
const pageUrl = `https://rivalsvision.com/player/${uid}`;
const profile = { steamId64: 'steam', uid, inGameName: '', note: 'Main', favorite: true, updatedAt: null, status: 'linked' };
const scope = 'game-11001-s22';
const hero = { id: '1014', name: 'The Punisher', image: '/static/game/punisher.webp' };
const rank = { name: 'Diamond III', image: '/static/game/diamond.webp' };
const playedAt = 1_790_000_000;

function publicPage(historyVisibility, summaryOverrides = {}) {
  const payload = {
    catalog: { heroes: [hero] },
    reads: {
      [`/api/players/${uid}/summary`]: {
        player: { uid, name: 'TestPlayer', level: 61 },
        live_scope: scope,
        rank: { observed: rank, observed_at: playedAt },
        current_competitive: { scope_id: scope, fetched_at: playedAt - 60, value: {
          name: 'Diamond III', score: 4250, points: 50,
          seasons: [{ peak: rank, peak_level: 13, peak_score: 4280 }, { peak: { name: 'Grandmaster III' }, peak_level: 16, peak_score: 4550 }],
        } },
        season: { matches: 10, wins: 6, losses: 3, draws: 1 },
        heroes: [{ entity: hero, matches: 5, wins: 3, losses: 2, kda: 3.5 }],
        proficiency: { heroes: [{ hero_id: hero.id, tier: 'Champion', level: 70 }] },
        presence: { state: 'stale', value: { available: true, status: 'online' } },
        ...summaryOverrides,
      },
      [`/api/players/${uid}/matches?season=all&limit=16&mode=all`]: {
        private_view: historyVisibility,
        items: [{
          match_uid: 'match-current', scope, played_at: playedAt, mode_name: 'Competitive', score: { 0: 3, 1: 4 },
          map: { name: 'Central Park', mode: 'Convergence' },
          player: { uid, camp: 1, outcome: 'win', hero_entity: hero, rank, rank_level: 13, rank_score: 4278, rank_delta: 28, stats: { kills: 20, deaths: 5, assists: 0 } },
        }],
      },
    },
  };
  return new Response(`<script type="application/json" id="vision-boot">${JSON.stringify(payload)}</script>`);
}

test('RivalsVision refresh reads the public page and maps embedded stats', async () => {
  const client = new RivalsVisionApi(async (url, init) => {
    assert.equal(url, pageUrl);
    assert.equal(init.redirect, 'error');
    return publicPage();
  });
  const result = await client.refresh({ ...profile, uid: ` ${uid} `, stats: { source: 'Rivals Data via SDK API', factionName: 'Old source' } });
  assert.equal(result.uid, uid);
  assert.equal(result.inGameName, 'TestPlayer');
  assert.equal(result.note, 'Main');
  assert.equal(result.status, 'synced');
  assert.equal(result.stats.source, 'RivalsVision public profile');
  assert.equal(result.stats.factionName, undefined);
  assert.equal(result.stats.rank, 'Diamond III');
  assert.equal(result.stats.rankScore, 4278);
  assert.equal(result.stats.rankProgress, 78);
  assert.equal(result.stats.peakRank, 'Grandmaster III');
  assert.equal(result.stats.peakRankScore, 50);
  assert.equal(result.stats.winRate, 60);
  assert.equal(result.stats.heroStats[0].winRate, 60);
  assert.equal(result.stats.proficiency[0].tier, 'Champion');
  assert.equal(result.stats.matchHistory[0].score, '4:3');
  assert.equal(result.stats.matchHistory[0].kda, 4);
  assert.equal(result.stats.matchHistory[0].heroIconUrl, 'https://rivalsvision.com/static/game/punisher.webp');
  assert.equal((await client.trackedPlayer(uid, true)).presence, 'unknown');
});

test('RivalsVision keeps private matches out and detects missing or changed pages', async () => {
  const client = new RivalsVisionApi(async () => publicPage('owner'));
  const result = await client.refresh({ ...profile, inGameName: 'Saved name' });
  assert.equal(result.inGameName, 'Saved name');
  assert.equal(result.stats.matchHistoryVisible, false);
  assert.deepEqual(result.stats.matchHistory, []);
  await assert.rejects(new RivalsVisionApi(async () => new Response(null, { status: 404 })).trackedPlayer(uid), /could not find/i);
  await assert.rejects(new RivalsVisionApi(async () => new Response('<html></html>')).trackedPlayer(uid), /did not return a public profile/i);
  await assert.rejects(client.trackedPlayer('not-a-uid'), /valid Marvel Rivals UID/i);
});

test('RivalsVision uses observed historical peaks when career placements are unavailable', async () => {
  const client = new RivalsVisionApi(async () => publicPage(undefined, {
    current_competitive: null,
    seasons: [
      { peak: { rank: { name: 'Celestial III' }, score: 4930 } },
      { peak: { rank: { name: 'Eternity' }, score: 5150 } },
      { peak: { rank: { name: 'One Above All', image: '/static/game/one-above-all.webp' }, score: 5570.4 } },
    ],
  }));
  const { stats } = await client.refresh(profile);
  assert.equal(stats.peakRank, 'One Above All');
  assert.equal(stats.peakRankScore, 500);
  assert.equal(stats.peakRankIconUrl, 'https://rivalsvision.com/static/game/one-above-all.webp');
});

test('RivalsVision combines career placements and observed peaks, comparing tier before score', async () => {
  const client = new RivalsVisionApi(async () => publicPage(undefined, {
    current_competitive: { value: { seasons: [
      { peak: { name: 'One Above All' }, peak_level: 23, peak_score: 5479.9 },
      { peak: { name: 'Eternity' }, peak_level: 22, peak_score: 5600 },
    ] } },
    seasons: [{ peak: { rank: { name: 'One Above All' }, score: 5392.8 } }],
  }));
  const { stats } = await client.refresh(profile);
  assert.equal(stats.peakRank, 'One Above All');
  assert.equal(stats.peakRankScore, 409);
});
