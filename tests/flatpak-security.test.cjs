const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { flatpakSteamCommand } = require('../dist-electron/steam-linux.js');

const builder = name => fs.readFileSync(path.join(__dirname, '..', 'builders', name), 'utf8');
const clients = ['native', 'flatpak'];
const steamId = 'com.valvesoftware.Steam';
const launch = ['-silent', '-applaunch', '2767030'];

test('Flatpak grants Steam config directories only and does not shadow system commands', () => {
  const script = builder('build-flatpak.sh');
  const grants = [...script.matchAll(/--filesystem='([^']+)'/g)].map(match => match[1]);
  assert.ok(grants.includes('~/.local/share/Steam/config'));
  assert.ok(grants.includes('~/.var/app/' + steamId + '/.local/share/Steam/config'));
  for (const grant of grants) assert.ok(grant.endsWith('/config'), grant);
  assert.doesNotMatch(script, /export PATH=|--filesystem=(home|host)|--socket=(session|system)-bus/);
});

test('Flatpak command selection accepts only Steam open, shutdown and Marvel Rivals launch', () => {
  for (const client of clients) {
    const root = client === 'native' ? '/home/deck/.local/share/Steam' : '/home/deck/.var/app/' + steamId + '/.local/share/Steam';
    for (const [action, args] of [['open', []], ['shutdown', ['-shutdown']], ['launch', launch]]) {
      assert.deepEqual(flatpakSteamCommand(root, args), {
        command: '/app/bin/rival-shift-steam', args: [client + '-' + action],
      });
    }
    for (const args of [['-shutdown', 'extra'], ['-silent', '-applaunch', '1'], ['-login']]) {
      assert.throws(() => flatpakSteamCommand(root, args), /Unsupported/);
    }
  }
});

test('Steam bridge generates exact host argv and rejects additional input', { skip: process.platform !== 'linux' }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rivalshift-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock');
  const bridge = path.join(dir, 'bridge');
  fs.writeFileSync(mock, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  // No real host command is ever run by this test.
  const script = builder('steam-host.sh').replace('/usr/bin/flatpak-spawn', '"$MOCK"');
  assert.doesNotMatch(script, /flatpak-spawn/);
  fs.writeFileSync(bridge, script);
  const invoke = (...args) => execFileSync('/bin/sh', [bridge, ...args], {
    encoding: 'utf8', env: { MOCK: mock, PATH: dir },
  }).trim().split('\n');
  const host = ['--host', '--directory=/'];
  assert.deepEqual(invoke('processes'), [...host, 'ps', '-u', String(process.getuid()), '-o', 'pid=,comm=']);
  for (const client of clients) {
    const prefix = client === 'native' ? [...host, 'steam'] : [...host, 'flatpak', 'run', steamId];
    assert.deepEqual(invoke(client + '-open'), prefix);
    assert.deepEqual(invoke(client + '-shutdown'), [...prefix, '-shutdown']);
    assert.deepEqual(invoke(client + '-launch'), [...prefix, ...launch]);
  }
  for (const args of [[], ['other'], ['processes', 'extra'], ['native-open', 'extra'], ['flatpak-launch', '1']]) {
    assert.throws(() => invoke(...args), { status: 64 });
  }
});
