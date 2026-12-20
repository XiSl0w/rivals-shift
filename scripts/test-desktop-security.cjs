// Run with Electron after building. Only temporary profiles are used.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ProfileStore } = require('../dist-electron/store');
const { profileCipher } = require('../dist-electron/profile-protection');
const { requireTrustedFrame } = require('../dist-electron/ipc-security');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rival-shift-security-'));
app.setPath('userData', dir);
app.whenReady().then(async () => {
  const store = new ProfileStore(dir, profileCipher());
  await store.migrateRivalsVision();
  const original = { steamId64: '76561198000000001', note: 'temporary profile data', uid: '123', inGameName: 'Test' };
  await store.save(original);
  if (process.platform === 'linux' && app.commandLine.getSwitchValue('password-store') === 'basic') {
    await assert.rejects(store.setProtected(true), /keyring/);
    assert.equal(store.isProtected(), false);
    console.log('Insecure Linux key storage rejected');
  } else {
    await store.setProtected(true);
    assert.ok(!fs.readFileSync(store.path(), 'utf8').includes(original.note));
    const reopened = new ProfileStore(dir, profileCipher());
    await reopened.migrateRivalsVision();
    assert.equal((await reopened.get(original.steamId64)).note, original.note);
    await reopened.setProtected(false);
    console.log('OS encryption and decryption passed');
  }
  const html = path.join(dir, 'test.html');
  fs.writeFileSync(html, '<!doctype html><title>IPC check</title>');
  const win = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    preload: path.resolve(__dirname, '../dist-electron/preload.js'),
  } });
  ipcMain.handle('profiles:protected', event => {
    requireTrustedFrame(event, win.webContents, pathToFileURL(html).href);
    return true;
  });
  await win.loadFile(html);
  assert.equal(await win.webContents.executeJavaScript('window.rivalShift.getProfileProtection()'), true);
  assert.equal(await win.webContents.executeJavaScript('typeof process'), 'undefined');
  console.log('Main-frame IPC passed');
  win.destroy();
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
app.on('quit', () => fs.rmSync(dir, { recursive: true, force: true }));
