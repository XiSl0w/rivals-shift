const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DISCORD_APPLICATION_ID, RIVAL_SHIFT_WEBSITE_URL, DiscordPresence, buildDiscordActivity, discordPresenceStartedAt, discordRankIconUrl } = require('../dist-electron/discord.js');

test('Discord presence uses the built-in application ID', () => {
  const presence = new DiscordPresence(() => {});
  const status = presence.getStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.clientId, '1535197736289439786');
  assert.equal(status.clientId, DISCORD_APPLICATION_ID);
});

test('Discord presence can be turned off without changing its application ID', async () => {
  const presence = new DiscordPresence(() => {});
  const status = await presence.setEnabled(false);
  assert.equal(status.enabled, false);
  assert.equal(status.state, 'disabled');
  assert.equal(status.clientId, DISCORD_APPLICATION_ID);
  assert.equal(status.message, 'Rich Presence is turned off.');
});

test('Discord activity shows the viewed account, rank, and public rank badge', () => {
  const activity = buildDiscordActivity(4, 'need flirty gf', new Date('2026-08-07T00:00:00Z'), 'Celestial 2', 'https://assets.example/ranks/celestial.webp');
  assert.equal(activity.details, 'need flirty gf · Celestial 2');
  assert.equal(activity.state, 'Managing 4 accounts');
  assert.equal(activity.smallImageKey, 'https://rivalsdata.com/assets/ranks/celestial.webp');
  assert.equal(activity.smallImageText, 'Celestial 2');
  assert.equal(activity.largeImageText, 'Rival Shift · Marvel Rivals Companion');
  assert.equal(activity.largeImageKey, 'https://raw.githubusercontent.com/XiSl0w/rivals-shift/private-source/build/discord-rs.png');
  assert.ok(fs.existsSync(path.join(__dirname, '../build/discord-rs.png')));
  assert.deepEqual(activity.buttons, [{ label: 'Get Rival Shift', url: 'https://rivalshift.xislow.dev' }, { label: 'Join Discord', url: 'https://discord.gg/dae6UVsgJM' }]);
  assert.equal(activity.buttons[0].url, RIVAL_SHIFT_WEBSITE_URL);
  assert.equal(buildDiscordActivity(4, 'name', new Date(), 'Diamond 1', 'data:image/webp;base64,rank').smallImageKey, 'https://rivalsdata.com/assets/ranks/diamond.webp');
  assert.equal(buildDiscordActivity(4, '', new Date()).details, 'Marvel Rivals Accounts Manager');
  assert.equal(buildDiscordActivity(4, '', new Date()).state, '4 Accounts Ready To Shift');
});

test('Discord rank badges cover every competitive tier and reject local fallback images', () => {
  assert.match(discordRankIconUrl('Bronze 3'), /bronze\.webp$/);
  assert.match(discordRankIconUrl('One Above All'), /one-above-all\.webp$/);
  assert.equal(discordRankIconUrl('Unknown', 'data:image/webp;base64,rank'), undefined);
  assert.equal(discordRankIconUrl('Unknown', 'https://assets.example/custom.png'), 'https://assets.example/custom.png');
});

test('Discord presence tracks live-game state only when live context is supplied', () => {
  const startedAt = new Date('2026-08-07T00:00:00Z');
  const checking = buildDiscordActivity(4, 'Elsa', startedAt, 'Celestial 3', '', { status: 'checking', playerName: 'Elsa' });
  assert.equal(checking.details, 'Elsa · Celestial 3');
  assert.equal(checking.state, 'Looking for a live match…');

  const active = buildDiscordActivity(4, 'Elsa', startedAt, 'Celestial 3', '', { status: 'in-game', points: 40, mode: 'Competitive', map: 'Spider-Islands', elapsed: '06:31', checkedAt: '2026-08-07T00:10:00Z' });
  assert.equal(active.details, 'Elsa · Celestial 3 · 40 RS');
  assert.equal(active.state, 'Competitive · Spider-Islands');
  assert.equal(active.startTimestamp.toISOString(), '2026-08-07T00:03:29.000Z');

  const offline = buildDiscordActivity(4, 'Elsa', startedAt, 'Celestial 3', '', { status: 'offline', playerName: 'Elsa' });
  assert.equal(offline.state, 'Waiting for the next match');
  assert.equal(buildDiscordActivity(4, 'Elsa', startedAt, 'Celestial 3').details, 'Elsa · Celestial 3');
  assert.equal(discordPresenceStartedAt(startedAt, { status: 'in-game', elapsed: 'bad', checkedAt: '2026-08-07T00:10:00Z' }), startedAt);
});

test('private and missing profiles suppress personal fields and respect the count setting', () => {
  const start = new Date();
  const live = { status: 'in-game', mode: 'Competitive', map: 'Arakko', startedAt: '2020-01-01T00:00:00Z', customLine: 'Private info', points: 40 };
  const hidden = buildDiscordActivity(42, '', start, 'Celestial 3', '', live);
  assert.equal(hidden.details, 'Marvel Rivals Accounts Manager');
  assert.equal(hidden.state, '42 Accounts Ready To Shift');
  assert.equal(hidden.startTimestamp, start);
  assert.equal(hidden.smallImageKey, undefined);
  assert.equal(hidden.smallImageText, undefined);
  assert.equal(buildDiscordActivity(42, '', start, '', '', { ...live, hideCount: true }).state, 'Ready To Shift');
});

test('custom text, hidden count, zero points and live start times', () => {
  const setup = options => buildDiscordActivity(42, 'Elsa', new Date(), 'Diamond 1', '', options);
  assert.equal(setup({ hideCount: true }).state, 'Managing accounts');
  assert.equal(setup({ points: 0 }).smallImageText, 'Diamond 1 · 0 RS');
  const start = '2020-01-01T00:00:00.000Z';
  const live = setup({ status: 'in-game', startedAt: start, customLine: '  Playing with friends  ' });
  assert.equal(live.state, 'Playing with friends');
  assert.equal(live.startTimestamp.toISOString(), start);
});

test('Discord reconnects automatically when the desktop client is reopened', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'electron', 'discord.ts'), 'utf8');
  assert.match(source, /scheduleReconnect\(\)/);
  assert.match(source, /15_000/);
  assert.match(source, /Discord is closed\. Rival Shift will reconnect automatically\./);
  assert.match(source, /start\(enabled = true\): void/);
});
