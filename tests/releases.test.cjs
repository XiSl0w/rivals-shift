const test = require('node:test');
const assert = require('node:assert/strict');
const releases = require('../src/releases.json');

test('the announcement and extension ship with the current desktop release', () => {
  const { version } = require('../package.json');
  assert.equal(releases[0].version, version);
  assert.equal(require('../extension/manifest.json').version, version);
  assert.ok(releases[0].changes.length);
  assert.equal(new Set(releases.map(item => item.version)).size, releases.length);
  for (const { title, teaser } of releases) assert.ok(title && teaser);
});
