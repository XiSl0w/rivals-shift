const assert = require('node:assert/strict');
const test = require('node:test');
const { parseRivalsVisionLiveSnapshot, parseRivalsVisionLiveUpdate, hasHiddenRivalsVisionNames } = require('../src/rivalsvision-live.ts');
const { suggestRivalsVisionBans } = require('../src/rivalsvision-ban-advice.ts');

const uid = '1073598466';
test('RivalsVision supplies the map and match start independently of capture time', () => {
  const { game } = parseRivalsVisionLiveSnapshot({ ...payload, game: { ...payload.game, start_time: 1796454700 } }, uid);
  assert.equal(game.startedAt, new Date(1796454700000).toISOString());
  assert.equal(game.map, 'Arakko');
});
const hero = { name: 'Psylocke', image: '/static/game/psylocke.webp' };
const hela = { name: 'Hela' };
const payload = {
  uid, state: 'ready', status_at: 1796455000,
  game: {
    mode: 'Competitive', perspective_camp: 2, map: { name: 'Arakko', mode: 'Convoy', images: { 1280: '/static/game/arakko.webp' } },
    players: [
      { uid: '98765', name: 'Private name', name_hidden: true, camp: 1, slot: 0, icon: '/static/game/private-avatar.webp',
        heroes: [{ entity: hela, share: 0.8 }] },
      { uid, name: 'Public player', camp: 2, slot: 1, icon: '/static/game/avatar.webp',
        rank: { name: 'Celestial II', image: '/static/game/celestial.webp', points: 42, points_to_next: 100 },
        record: { wins: 17, losses: 3, win_rate: 85 }, role_read: { label: 'DPS' }, pool: { label: 'one-trick leaning' },
        heroes: [{ entity: hero, share: 0.5 }], recent: [{ is_win: 1, entity: hero, played_at: 1796455000 }, { is_win: 0 }] },
    ],
    bans: {
      read_players: { own: 6, enemy: 5 },
      ban: [{ hero, win_chance: 0.59, players: [{ uid: '98765', name: 'Private name', share: 0.8, on: 0.7, off: 0.4, games_on: 10 }] }],
      leave: [{ hero: { name: 'Hela' }, costs: [{ uid, name: 'Public player', share: 0.55 }] }],
    },
  },
};

test('RivalsVision snapshots preserve ranks, roles, hero shares and team perspective', () => {
  const result = parseRivalsVisionLiveSnapshot({ data: payload }, uid);
  assert.equal(result.game.map, 'Arakko');
  assert.equal(result.game.mapImage, 'https://rivalsvision.com/static/game/arakko.webp');
  const [own, enemies] = result.game.teams;
  assert.equal(own.camp, 2);
  assert.equal(own.label, 'Tracked team');
  assert.equal(own.side, 'ally');
  assert.equal(own.players[0].points, 42);
  assert.equal(own.players[0].avatar, 'https://rivalsvision.com/static/game/avatar.webp');
  assert.equal(own.players[0].rankImage, 'https://rivalsvision.com/static/game/celestial.webp');
  assert.equal(own.players[0].winRate, 85);
  assert.equal(own.players[0].roles, 'DPS');
  assert.equal(own.players[0].heroes[0].share, 0.5);
  assert.deepEqual(own.players[0].recent.map((match) => match.outcome), ['win', 'loss']);
  assert.equal(own.players[0].recent[0].hero.name, 'Psylocke');
  assert.equal(own.players[0].recent[0].playedAt, new Date(1796455000 * 1000).toISOString());
  assert.equal(enemies.players[0].name, 'Hidden player');
  assert.equal(enemies.side, 'enemy');
  assert.equal(enemies.players[0].avatar, undefined);
  assert.doesNotMatch(JSON.stringify(result), /Private name|98765|private-avatar/);
});

test('local bans use the roster even when the upstream list is missing or suggests the opposite', () => {
  const snapshot = parseRivalsVisionLiveSnapshot(payload);
  const advice = suggestRivalsVisionBans(snapshot.game.teams);
  assert.deepEqual(advice.suggested.map((ban) => ban.hero.name), ['Hela']);
  assert.deepEqual(advice.caution.map((ban) => ban.hero.name), ['Psylocke']);
  assert.equal(advice.ownRead, 1);
  assert.equal(advice.enemyRead, 1);
  assert.equal(advice.suggested[0].evidence[0].name, undefined);
  assert.equal(advice.caution[0].evidence[0].name, 'Public player');
  assert.equal(advice.suggested[0].winChance, undefined);
  const withoutBans = structuredClone(payload);
  delete withoutBans.game.bans;
  assert.deepEqual(suggestRivalsVisionBans(parseRivalsVisionLiveSnapshot(withoutBans).game.teams), advice);
});

test('draft advice protects an ally main even when an opponent plays the same hero heavily', () => {
  const snapshot = structuredClone(payload);
  snapshot.game.players[1].heroes.push({ entity: { name: ' HELA ' }, share: 0.45 });
  const advice = suggestRivalsVisionBans(parseRivalsVisionLiveSnapshot(snapshot).game.teams);
  const caution = advice.caution.find((ban) => ban.hero.name === 'Hela');
  assert.ok(caution);
  assert.deepEqual(caution.evidence.map((evidence) => evidence.side), ['enemy', 'friendly']);
  assert.ok(!advice.suggested.some((ban) => ban.hero.name === 'Hela'));
});

test('draft advice ranks repeat recent picks and discounts a one-match win', () => {
  const snapshot = structuredClone(payload);
  delete snapshot.game.players[0].heroes;
  snapshot.game.players[0].recent = [
    ...Array.from({ length: 4 }, () => ({ is_win: 1, entity: hela })),
    { is_win: 1, entity: { name: 'Storm' } },
    ...Array.from({ length: 3 }, () => ({ is_win: 0, entity: { name: 'Groot' } })),
    { is_win: 1 },
  ];
  const advice = suggestRivalsVisionBans(parseRivalsVisionLiveSnapshot(snapshot).game.teams);
  assert.deepEqual(advice.suggested.map((ban) => ban.hero.name), ['Hela']);
  assert.deepEqual(advice.suggested[0].evidence[0], {
    side: 'enemy', name: undefined, reportedShare: undefined, heroMatches: 4, heroWins: 4, recentMatches: 8,
  });
  delete snapshot.game.perspective_camp;
  assert.equal(suggestRivalsVisionBans(parseRivalsVisionLiveSnapshot(snapshot).game.teams), null);
});

test('draft advice gives a proven enemy main priority over an equally common losing pick', () => {
  const snapshot = structuredClone(payload);
  const recent = (entity, wins) => [
    ...Array.from({ length: 8 }, (_, index) => ({ entity, is_win: Number(index < wins) })),
    { entity: { name: 'Luna Snow' }, is_win: 0 },
    { entity: { name: 'Gambit' }, is_win: 0 },
  ];
  snapshot.game.players[0] = { camp: 1, name: 'First', recent: recent({ name: 'White Fox' }, 2) };
  snapshot.game.players.push({ camp: 1, name: 'Second', recent: recent(hela, 6) });
  const advice = suggestRivalsVisionBans(parseRivalsVisionLiveSnapshot(snapshot).game.teams);
  assert.deepEqual(advice.suggested.map((ban) => ban.hero.name), ['Hela', 'White Fox']);
});

test('RivalsVision groups only teammates with a shared party identifier', () => {
  const snapshot = structuredClone(payload);
  const shared = 'private-opaque-party-id';
  snapshot.game.players = [
    { ...snapshot.game.players[0], party_id: shared },
    { ...snapshot.game.players[1], party_id: shared },
    { camp: 2, slot: 2, name: 'Ally', party_id: shared },
    { camp: 2, slot: 3, name: 'Solo', party_id: 'unique-private-id' },
    { camp: 2, slot: 4, name: 'Solo 2', party_id: '0' },
    { camp: 2, slot: 5, name: 'Solo 3', party_id: '0' },
  ];
  const result = parseRivalsVisionLiveSnapshot(snapshot);
  const [allies, opponents] = result.game.teams;
  assert.deepEqual(allies.players.map((player) => player.party), [{ number: 1, size: 2 }, { number: 1, size: 2 }, undefined, undefined, undefined]);
  assert.equal(opponents.players[0].party, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private-opaque|unique-private/);
});

test('RivalsVision imports offline state and rejects mismatched or incomplete roster files', () => {
  const result = parseRivalsVisionLiveSnapshot({ uid, state: 'offline', title: 'Not in a live game' });
  assert.equal(result.state, 'offline');
  assert.equal(result.game, undefined);
  assert.throws(() => parseRivalsVisionLiveSnapshot(payload, '1234'), /different player/i);
  assert.throws(() => parseRivalsVisionLiveSnapshot({ data: payload, truncated: 'shortened' }), /complete/i);
  assert.throws(() => parseRivalsVisionLiveSnapshot({ uid, state: 'ready', game_unchanged: true, game: null }), /full RivalsVision snapshot/i);
});

test('RivalsVision preserves a matching lobby on unchanged updates and only shows names after the feed unmasks them', () => {
  const masked = parseRivalsVisionLiveUpdate({ ...payload, game_version: 'a' }, uid, null).snapshot;
  assert.equal(hasHiddenRivalsVisionNames(masked), true);
  const unchanged = { uid, state: 'ready', game_unchanged: true, game_version: 'a', retry_after: 17, game: null };
  assert.deepEqual(parseRivalsVisionLiveUpdate(unchanged, uid, masked), { snapshot: masked, retryAfterMs: 17_000 });
  assert.throws(() => parseRivalsVisionLiveUpdate({ ...unchanged, game_version: 'other' }, uid, masked), /matching lobby/);
  const revealed = structuredClone(payload);
  revealed.game.players[0].name_hidden = false;
  const result = parseRivalsVisionLiveUpdate(revealed, uid, masked).snapshot;
  assert.equal(hasHiddenRivalsVisionNames(result), false);
});

test('RivalsVision shows replay names published in the live roster while honoring actual masks', () => {
  const snapshot = structuredClone(payload);
  const enemy = snapshot.game.players[0];
  Object.assign(enemy, { hidden: false, name_source: 'replay', name: 'Published replay name' });
  const revealed = parseRivalsVisionLiveSnapshot(snapshot);
  assert.equal(revealed.game.teams[1].players[0].name, 'Published replay name');
  assert.equal(suggestRivalsVisionBans(revealed.game.teams).suggested[0].evidence[0].name, 'Published replay name');
  assert.equal(hasHiddenRivalsVisionNames(revealed), false);

  for (const flags of [
    { hidden: true },
    { name: '*****12' },
    { name: null, observed_name: 'Unpublished identity' },
    { name_source: 'other', observed_name: 'Unpublished identity' },
  ]) {
    const masked = structuredClone(snapshot);
    Object.assign(masked.game.players[0], flags);
    const result = parseRivalsVisionLiveSnapshot(masked);
    assert.equal(result.game.teams[1].players[0].name, 'Hidden player');
    assert.equal(suggestRivalsVisionBans(result.game.teams).suggested[0].evidence[0].name, undefined);
    assert.equal(hasHiddenRivalsVisionNames(result), true);
    assert.doesNotMatch(JSON.stringify(result), /Published replay name|Unpublished identity/);
  }
});
