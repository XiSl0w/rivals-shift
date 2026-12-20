const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, stat } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { prepareExtension } = require('../dist-electron/bridge-security.js');
const { RivalsDataBridge, RIVALS_DATA_EXTENSION_VERSION } = require('../dist-electron/rivals-bridge.js');
const { requireTrustedFrame, validateAction } = require('../dist-electron/ipc-security.js');

test('only the expected app document in the current top-level window can invoke IPC', () => {
  const url = 'file:///app/dist/index.html';
  const mainFrame = { url };
  const sender = { mainFrame, isDestroyed: () => false };
  const event = { sender, senderFrame: mainFrame };
  requireTrustedFrame(event, sender, url);
  for (const invalid of [{ sender: {}, senderFrame: mainFrame }, { sender, senderFrame: { url } }, { sender }]) {
    assert.throws(() => requireTrustedFrame(invalid, sender, url));
  }
  mainFrame.url = 'https://example.invalid/';
  assert.throws(() => requireTrustedFrame(event, sender, url));
  assert.throws(() => requireTrustedFrame(event, undefined, url));
});

test('account and launcher actions reject malformed arguments before dispatch', () => {
  const steamId64 = '76561198000000001';
  validateAction('steam:switch', { steamId64, launchGame: true });
  validateAction('live-match:check', { steamId64, restart: true, forceRefresh: false });
  assert.throws(() => validateAction('steam:switch', { steamId64, launchGame: 'false' }));
  assert.throws(() => validateAction('accounts:hide', '__proto__'));
  assert.throws(() => validateAction('launcher-skip:set', 1));
});

async function paired(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rs-pair-'));
  const dir = path.join(root, 'extension');
  const source = path.resolve(__dirname, '../extension');
  const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
  assert.ok(!manifest.permissions.includes('tabs'));
  const key = await prepareExtension(source, dir);
  const server = new RivalsDataBridge(dir, 0, key);
  await server.start();
  t.after(async () => { server.close(); await rm(root, { force: true, recursive: true }); });
  return { dir, source, server, base: 'http://127.0.0.1:' + server.port(), key };
}

test('pairing persists locally, stays out of health responses and differs per installation', async t => {
  const { source, dir, base, key } = await paired(t);
  assert.equal(await prepareExtension(source, dir), key);
  assert.notEqual(await prepareExtension(source, dir + '-other'), key);
  if (process.platform !== 'win32') assert.equal((await stat(path.join(dir, 'pairing.js'))).mode & 0o077, 0);
  const res = await fetch(base + '/v1/health');
  assert.deepEqual(await res.json(), { ok: true, connected: false });
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('unsigned and cross-origin requests cannot claim jobs or register the extension', async t => {
  const { server, base } = await paired(t);
  for (const route of ['status', 'jobs', 'jobs/cancelled']) {
    const url = base + '/v1/' + route + '?version=' + RIVALS_DATA_EXTENSION_VERSION;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Origin: 'https://example.invalid' } })).status, 403);
  }
  assert.equal(server.status().connected, false);
});

test('actual service worker and desktop authenticate both ways and reject replays', async t => {
  const { dir, server, base } = await paired(t);
  let captured;
  let tamper = false;
  const context = vm.createContext({
    crypto: webcrypto, URL, TextEncoder,
    chrome: { runtime: { getManifest: () => ({ version: RIVALS_DATA_EXTENSION_VERSION }) } },
    fetch: async (url, init) => {
      const target = base + url.pathname + url.search;
      captured = [target, init];
      const result = await fetch(target, init);
      return tamper ? new Response('[]', { headers: result.headers }) : result;
    },
  });
  const script = await readFile(path.join(dir, 'background.js'), 'utf8');
  const pairing = await readFile(path.join(dir, 'pairing.js'), 'utf8');
  context.importScripts = () => vm.runInContext(pairing, context);
  vm.runInContext(script.slice(0, script.indexOf('chrome.runtime.onInstalled')), context);
  await context.bridge('/status');
  assert.equal(server.status().connected, true);
  assert.equal((await fetch(...captured)).status, 401);
  const profile = { uid: '123456789', inGameName: 'Test' };
  const refresh = server.refresh(profile);
  const [job] = await context.bridge('/jobs');
  const post = body => context.bridge('/jobs/' + job.id + '/complete', { method: 'POST', body: JSON.stringify(body) });
  await assert.rejects(post({ uid: '999' }), /400/);
  await post({ uid: profile.uid, name: '玩家' });
  assert.equal((await refresh).name, '玩家');
  tamper = true;
  await assert.rejects(context.bridge('/status'), /Invalid desktop response/);
});

test('local encryption survives restarts and a locked keyring cannot overwrite the file', async t => {
  const { ProfileStore } = require('../dist-electron/store.js');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rs-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cipher = { encrypt: value => Buffer.from(value), decrypt: bytes => bytes.toString() };
  const store = new ProfileStore(dir, cipher);
  await store.migrateRivalsVision();
  await store.save({ steamId64: '76561198000000001', note: 'private notes', uid: '123', inGameName: 'Test' });
  const original = await store.profiles();
  assert.equal(store.isProtected(), false);
  await store.setProtected(true);
  await store.hideAccount('76561198000000001');
  const saved = await readFile(store.path(), 'utf8');
  assert.match(saved, /^RIVALSHIFT-OS-1\n/);
  const locked = new ProfileStore(dir, { ...cipher, decrypt() { throw new Error('locked'); } });
  await assert.rejects(locked.migrateRivalsVision(), /locked/);
  await assert.rejects(locked.replaceProfiles({}), /locked/);
  assert.equal(await readFile(store.path(), 'utf8'), saved);
  const next = new ProfileStore(dir, cipher);
  await next.migrateRivalsVision();
  assert.equal(next.isProtected(), true);
  assert.deepEqual(await next.profiles(), original);
  await next.setProtected(false);
  assert.deepEqual(await new ProfileStore(dir).profiles(), original);
});

test('failed OS encryption verification keeps the original profile file untouched', async t => {
  const { ProfileStore } = require('../dist-electron/store.js');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rs-verify-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new ProfileStore(dir, { encrypt: () => Buffer.of(0), decrypt: () => 'wrong' });
  await store.migrateRivalsVision();
  const before = await readFile(store.path(), 'utf8');
  await assert.rejects(store.setProtected(true), /verify/);
  assert.equal(store.isProtected(), false);
  assert.equal(await readFile(store.path(), 'utf8'), before);
});
