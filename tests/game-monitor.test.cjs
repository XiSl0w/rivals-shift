const { test } = require('node:test');
const assert = require('node:assert/strict');
const { GameMonitor } = require('../dist-electron/game-monitor');

test('monitor shares a pending probe, caches reads and only reports transitions', async () => {
  const updates = [];
  let calls = 0;
  let running = false;
  const monitor = new GameMonitor(async () => { calls++; return running; }, (...args) => updates.push(args));
  await Promise.all([monitor.read(), monitor.sample(), monitor.read()]);
  assert.equal(await monitor.read(), false);
  assert.equal(calls, 1);
  running = true;
  await monitor.sample();
  await monitor.sample();
  assert.equal(await monitor.read(), true);
  running = false;
  await monitor.sample();
  assert.deepEqual(updates, [[false, true], [true, false], [false, false]]);
});

test('probe failures retain the previous state and shutdown ignores late results', async () => {
  let finish;
  let calls = 0;
  const updates = [];
  const monitor = new GameMonitor(async () => {
    if (++calls === 1) return true;
    if (calls === 2) throw Error('process list unavailable');
    return new Promise(resolve => { finish = resolve; });
  }, running => updates.push(running));
  await monitor.start();
  assert.equal(await monitor.sample(), true);
  const pending = monitor.sample();
  monitor.stop();
  finish(false);
  await pending;
  assert.deepEqual(updates, [true]);
});

test('monitor uses one adaptive timer and stops cleanly', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let checks = 0;
  const monitor = new GameMonitor(async () => ++checks > 1, () => {});
  await monitor.start();
  t.mock.timers.tick(5000);
  await monitor.sample();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(checks, 2);
  t.mock.timers.tick(9999);
  assert.equal(checks, 2);
  t.mock.timers.tick(1);
  assert.equal(checks, 3);
  monitor.stop();
  t.mock.timers.tick(60000);
  assert.equal(checks, 3);
});
