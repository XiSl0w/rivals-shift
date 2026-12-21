const test = require('node:test');
const assert = require('node:assert/strict');

function mock(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

test('custom colors persist, derive a legible tint and restore preset values on reset', async t => {
  const { currentAccent, setAccent } = await import('../src/appearance-settings.ts');
  const properties = new Map();
  const root = { dataset: {}, style: { setProperty: properties.set.bind(properties), removeProperty: properties.delete.bind(properties) } };
  mock(t, 'document', { documentElement: root });
  const settings = new Map();
  mock(t, 'localStorage', { getItem: settings.get.bind(settings), setItem: settings.set.bind(settings), removeItem: settings.delete.bind(settings) });
  setAccent('#000000');
  assert.equal(currentAccent(), '#000000');
  assert.equal(properties.get('--accent-rgb'), '0, 0, 0');
  assert.equal(properties.get('--accent-2-rgb'), '176, 176, 176');
  setAccent('#ff6020');
  assert.equal(properties.get('--accent-rgb'), '255, 96, 32');
  setAccent('');
  assert.equal(properties.size, 0);
  assert.equal(currentAccent(), '');
  assert.equal(root.dataset.customAccent, undefined);
  setAccent('not a color');
  assert.equal(currentAccent(), '');
});

test('layout density persists across sessions and rejects unexpected values', async t => {
  const { currentDensity, setDensity } = await import('../src/appearance-settings.ts');
  let value = 'unknown';
  mock(t, 'localStorage', { getItem: () => value, setItem: (_, size) => { value = size; } });
  const root = { dataset: {} };
  mock(t, 'document', { documentElement: root });
  assert.equal(currentDensity(), 'Comfortable');
  for (const size of ['Compact', 'Spacious', 'Comfortable']) {
    setDensity(size);
    assert.equal(currentDensity(), size);
    assert.equal(root.dataset.density, size.toLowerCase());
  }
});

test('account cards use dark surfaces and the selected theme for action text and selection', () => {
  const css = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/styles.css'), 'utf8');
  assert.match(css, /\.accounts-home-pane \.account-card \{[^}]+var\(--surface-raised\),var\(--pane-bg\)/);
  assert.match(css, /\.account-card\.current-session-card\.selected \{[^}]+inset 0 3px var\(--accent-2\)/);
  assert.match(css, /\.card-open-stats \{[^}]+color: var\(--accent-2\)/);
  assert.doesNotMatch(css, /#a77eff|#a98de7/i);
});
