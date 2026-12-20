const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { linuxSteamRoot, linuxSteamCommand } = require('../dist-electron/steam-linux.js');
const { switchSteamAccount, openSteamLogin, launchMarvelRivals } = require('../dist-electron/steam.js');
const { parseVdf } = require('../dist-electron/vdf.js');

const flatpak = 'com.valvesoftware.Steam';
const id = '76561198000000002';
const original = '"users" { "76561198000000001" { "AccountName" "one" "MostRecent" "1" "RememberPassword" "1" } ' +
  '"' + id + '" { "AccountName" "two" "MostRecent" "0" "RememberPassword" "1" } }';

test('Steam launch dispatch distinguishes native Steam and Flatpak', () => {
  const args = ['-silent', '-applaunch', '2767030'];
  assert.deepEqual(linuxSteamCommand('/home/deck/.local/share/Steam', args), { command: 'steam', args });
  assert.deepEqual(linuxSteamCommand('/home/player/.var/app/' + flatpak + '/.local/share/Steam', args),
    { command: 'flatpak', args: ['run', flatpak, ...args] });
});

const linux = { skip: process.platform !== 'linux' };
async function fixture(t, subdir = '.local/share/Steam') {
  const home = await fs.mkdtemp(path.join(tmpdir(), 'rival shift-'));
  const env = { ...process.env };
  // Only fixture commands can run. Never contact the host Steam client.
  Object.assign(process.env, { PATH: home, HOME: home, XDG_CURRENT_DESKTOP: 'KDE', SteamGamepadUI: '0' });
  t.after(async () => {
    for (const key of ['PATH', 'HOME', 'XDG_CURRENT_DESKTOP', 'SteamGamepadUI']) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    await fs.rm(home, { recursive: true, force: true });
  });
  const root = path.join(home, subdir);
  const login = path.join(root, 'config/loginusers.vdf');
  const config = path.join(root, 'config/config.vdf');
  await fs.mkdir(path.dirname(login), { recursive: true });
  await fs.writeFile(login, original);
  await fs.writeFile(config, '"AlwaysShowUserChooser" "1"\n');
  const script = (name, body) => fs.writeFile(path.join(home, name), '#!/bin/sh\n' + body, { mode: 0o700 });
  await script('ps', 'echo "123 bash"');
  const log = path.join(home, 'log');
  async function launched(expected) {
    for (let i = 0; i < 100; i++) {
      if (await fs.readFile(log, 'utf8').catch(() => null) === expected) return;
      await delay(20);
    }
    assert.fail('Expected Steam command ' + expected);
  }
  return { home, root, login, config, script, launched };
}

test('Deck discovery resolves symlinks and rereads Steam changes after shutdown', linux, async t => {
  const { home, root, login, config, script, launched } = await fixture(t);
  await fs.mkdir(path.join(home, '.steam'));
  await fs.symlink(root, path.join(home, '.steam/steam'));
  assert.equal(await linuxSteamRoot(undefined, home, home), root);
  await script('ps', 'if [ -f "$HOME/stopped" ]; then echo "123 bash"; else echo "456 steam"; fi');
  await script('steam', 'if [ "$1" = "-shutdown" ]; then echo >> "$HOME/.local/share/Steam/config/loginusers.vdf"; : > "$HOME/stopped"; else echo "$@" > "$HOME/log"; fi');
  assert.deepEqual(await switchSteamAccount(id, true, root), { ok: true, accountName: 'two' });
  await launched('-silent -applaunch 2767030\n');
  assert.equal(await fs.readFile(login + '_last', 'utf8'), original + '\n');
  assert.equal(parseVdf(await fs.readFile(login, 'utf8')).users[id].MostRecent, '1');
  assert.equal(await fs.readFile(config, 'utf8'), '"AlwaysShowUserChooser" "0"\n');
  await openSteamLogin(root);
  await launched('\n');
  for (const user of Object.values(parseVdf(await fs.readFile(login, 'utf8')).users)) {
    assert.equal(user.MostRecent, '0');
    assert.equal(user.RememberPassword, '1');
  }
  assert.equal(await fs.readFile(config, 'utf8'), '"AlwaysShowUserChooser" "1"\n');
});

test('Flatpak discovery and game launch use the same installation', linux, async t => {
  const { home, root, script, launched } = await fixture(t, '.var/app/' + flatpak + '/.local/share/Steam');
  assert.equal(await linuxSteamRoot(undefined, home, home), root);
  await script('flatpak', 'echo "$@" > "$HOME/log"');
  await launchMarvelRivals(false, root);
  await launched('run ' + flatpak + ' -silent -applaunch 2767030\n');
});

test('Gaming Mode, active game, failed shutdown and missing launcher leave Steam state intact', linux, async t => {
  const { root, login, config, script } = await fixture(t);
  process.env.XDG_CURRENT_DESKTOP = 'gamescope';
  await assert.rejects(switchSteamAccount(id, true, root), /Desktop Mode/);
  process.env.XDG_CURRENT_DESKTOP = 'KDE';
  await script('ps', 'echo "123 Marvel-Win64-Sh"');
  await assert.rejects(switchSteamAccount(id, true, root), /Close Marvel Rivals/);
  await script('ps', 'echo "123 steam"');
  await assert.rejects(switchSteamAccount(id, true, root), /ENOENT/);
  await script('ps', 'echo "123 bash"');
  await assert.rejects(switchSteamAccount(id, true, root), /ENOENT/);
  assert.equal(await fs.readFile(login, 'utf8'), original);
  assert.equal(await fs.readFile(config, 'utf8'), '"AlwaysShowUserChooser" "1"\n');
});
