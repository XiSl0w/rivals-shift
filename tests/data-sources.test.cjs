const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPlayerProfileUrl } = require('../dist-electron/data-sources.js');

test('Rivals Data profile links use the linked UID', () => {
  assert.equal(buildPlayerProfileUrl(' 1822797559 '), 'https://rivalsdata.com/player/1822797559');
});

test('Rivals Data profile links require a UID', () => {
  assert.throws(() => buildPlayerProfileUrl(''), /requires a Marvel Rivals UID/i);
});

test('RivalsVision opens a profile by UID or the site search by name', () => {
  assert.equal(buildPlayerProfileUrl(' 1828093339 ', 'rivalsvision'), 'https://rivalsvision.com/player/1828093339');
  assert.equal(buildPlayerProfileUrl('pemtra', 'rivalsvision'), 'https://rivalsvision.com/');
  assert.equal(buildPlayerProfileUrl('', 'rivalsvision'), 'https://rivalsvision.com/');
});

test('RivalsVision live links go to the selected player and require a numeric UID', () => {
  assert.equal(buildPlayerProfileUrl(' 1073598466 ', 'rivalsvision-live'), 'https://rivalsvision.com/player/1073598466/live');
  assert.throws(() => buildPlayerProfileUrl('123/live', 'rivalsvision-live'), /valid Marvel Rivals UID/i);
});
