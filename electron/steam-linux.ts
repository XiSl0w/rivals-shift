import { execFile, spawn } from 'node:child_process';
import { access, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const flatpakId = 'com.valvesoftware.Steam';

export function linuxSteamCommand(root: string, args: string[]) {
  return root.split('/').includes(flatpakId)
    ? { command: 'flatpak', args: ['run', flatpakId, ...args] }
    : { command: 'steam', args };
}

async function processes() {
  const { stdout } = await exec('ps', ['-u', String(process.getuid!()), '-o', 'pid=,comm=']);
  return stdout.trim().split('\n').map(row => {
    const [pid, name] = row.trim().split(/\s+/);
    return { pid, name };
  });
}

async function steamProcesses() {
  return (await processes()).filter(row => row.name === 'steam');
}

export async function linuxGameRunning(names: readonly string[]) {
  // Linux truncates process names to 15 bytes, including Wine processes.
  const targets = new Set(names.map(name => name.slice(0, 15).toLowerCase()));
  return (await processes()).some(row => targets.has(row.name?.toLowerCase()));
}

export async function linuxSteamRoot(override?: string, home = homedir(), data = process.env.XDG_DATA_HOME) {
  const flatpak = path.join(home, '.var/app', flatpakId);
  const candidates = override ? [override] : [
    path.join(home, '.steam/steam'), path.join(home, '.steam/root'),
    path.join(data || path.join(home, '.local/share'), 'Steam'),
    path.join(home, '.local/share/Steam'),
    path.join(flatpak, '.local/share/Steam'), path.join(flatpak, '.steam/steam'),
  ];
  const roots = new Set<string>();
  for (const candidate of candidates) {
    try {
      const root = await realpath(candidate);
      await access(path.join(root, 'config/loginusers.vdf'));
      roots.add(root);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code || '')) throw error;
    }
  }
  if (roots.size > 1) {
    for (const { pid } of await steamProcesses()) {
      const exe = await realpath('/proc/' + pid + '/exe').catch(() => '');
      for (const root of roots) if (exe.startsWith(root + '/')) return root;
    }
    throw new Error('Multiple Steam installations found. Open the Steam client you want to use and refresh.');
  }
  return roots.values().next().value ?? null;
}

let switching = false;

async function start(root: string, args: string[]) {
  const launch = linuxSteamCommand(root, args);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(launch.command, launch.args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

export async function launchLinuxGame(root: string, args: string[]) {
  if (switching) throw new Error('Wait for the Steam account switch to finish.');
  await start(root, args);
}

async function closeSteam(root: string) {
  if (!(await steamProcesses()).length) return;
  const shutdown = linuxSteamCommand(root, ['-shutdown']);
  await exec(shutdown.command, shutdown.args, { timeout: 20000 });
  let stopped = 0;
  for (let i = 0; i < 40; i++) {
    await delay(500);
    stopped = (await steamProcesses()).length ? 0 : stopped + 1;
    if (stopped >= 2) return;
  }
  throw new Error('Steam is still running. Close it in Desktop Mode and try again.');
}

async function replace(file: string, contents: string) {
  const temp = file + '.rivalshift-' + process.pid;
  await writeFile(temp, contents, { mode: 0o600, flag: 'wx' });
  try { await rename(temp, file); }
  finally { await rm(temp, { force: true }); }
}

export async function changeLinuxLogin(root: string, gameNames: readonly string[], args: string[],
  update: (source: string) => { accountName: string; contents: string },
  configure: (source: string) => string) {
  if (switching) throw new Error('A Steam account switch is already in progress.');
  if (process.env.XDG_CURRENT_DESKTOP?.toLowerCase().includes('gamescope') || process.env.SteamGamepadUI === '1') {
    throw new Error('Switch to Desktop Mode and open Rival Shift outside Steam to change accounts.');
  }
  switching = true;
  try {
    const login = path.join(root, 'config/loginusers.vdf');
    const config = path.join(root, 'config/config.vdf');
    update(await readFile(login, 'utf8')); // Validate the selection before closing Steam.
    if (await linuxGameRunning(gameNames)) throw new Error('Close Marvel Rivals before switching Steam accounts.');
    await closeSteam(root);
    // Steam writes the final login state during shutdown. Always edit the fresh copy.
    const original = await readFile(login, 'utf8');
    const { contents, accountName } = update(original);
    const settings = await readFile(config, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    const changed = configure(settings);
    if ((await steamProcesses()).length || await linuxGameRunning(gameNames)) {
      throw new Error('Steam or Marvel Rivals reopened. Close both and try again.');
    }
    await replace(login + '_last', original);
    await replace(login, contents);
    try {
      if (settings !== changed) await replace(config, changed);
      await start(root, args);
    } catch (error) {
      await replace(login, original);
      if (settings !== changed) await replace(config, settings);
      throw error;
    }
    return accountName;
  } finally { switching = false; }
}
