import test from 'node:test';
import assert from 'node:assert/strict';
import { createFavorites } from '../web/js/favorites.js';
import { createStore } from '../web/js/storage.js';

function memoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

// The server list comes from `server`; every write waits until the test settles its deferred.
function setup({ server = [], cached } = {}) {
  const store = createStore(memoryBackend());
  if (cached) store.setFavorites('42', cached);
  const writes = [];
  const api = {
    favorites: async () => server,
    markFavorite: (pid, id) => { const d = deferred(); writes.push({ op: 'mark', pid, id, d }); return d.promise; },
    unmarkFavorite: (pid, id) => { const d = deferred(); writes.push({ op: 'unmark', pid, id, d }); return d.promise; },
  };
  const changes = [];
  const errors = [];
  const favorites = createFavorites({ api, store, onChange: (ids) => changes.push(ids), onError: (e) => errors.push(e) });
  return { store, writes, changes, errors, favorites };
}
const tick = () => new Promise((r) => setImmediate(r));

test('load shows the cached list at once, then the server list, and caches it', async () => {
  const t = setup({ server: ['173', '174'], cached: ['1'] });
  const loading = t.favorites.load('42');
  assert.deepEqual(t.changes[0], ['1']);
  await loading;
  assert.deepEqual(t.favorites.ids(), ['173', '174']);
  assert.deepEqual(t.store.favorites('42'), ['173', '174']);
  assert.equal(t.favorites.has(173), true);
});

test('toggle shows the change at once and writes it to the account', async () => {
  const t = setup();
  await t.favorites.load('42');
  assert.equal(t.favorites.toggle('173'), true);
  assert.deepEqual(t.favorites.ids(), ['173']);
  await tick();
  assert.deepEqual(t.writes.map((w) => [w.op, w.pid, w.id]), [['mark', '42', '173']]);
  t.writes[0].d.resolve(null);
  await t.favorites.settled();
  assert.deepEqual(t.favorites.ids(), ['173']);
  assert.equal(t.favorites.toggle('173'), false);
  await tick();
  assert.equal(t.writes[1].op, 'unmark');
});

test('a failed write puts the channel back and reports the error', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  await tick();
  const boom = new Error('offline');
  t.writes[0].d.reject(boom);
  await t.favorites.settled();
  assert.deepEqual(t.favorites.ids(), []);
  assert.deepEqual(t.store.favorites('42'), []);
  assert.deepEqual(t.errors, [boom]);
});

test('writes go one at a time, and a failed older write does not undo a newer change', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  t.favorites.toggle('173');
  await tick();
  assert.equal(t.writes.length, 1, 'the second write waits for the first');
  t.writes[0].d.reject(new Error('x'));
  await tick();
  assert.deepEqual(t.favorites.ids(), [], 'the newer change (removed) stays');
  assert.equal(t.writes.length, 2);
  assert.equal(t.writes[1].op, 'unmark');
  t.writes[1].d.resolve(null);
  await t.favorites.settled();
  assert.deepEqual(t.favorites.ids(), []);
});

test('reloading the same profile keeps changes whose writes are pending', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  await t.favorites.load('42');
  assert.deepEqual(t.favorites.ids(), ['173']);
  await tick();
  t.writes[0].d.resolve(null);
  await t.favorites.settled();
  assert.deepEqual(t.favorites.ids(), ['173']);
});

test('after reset, answers of older writes change nothing, and toggle needs a profile', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  await tick();
  t.favorites.reset();
  t.writes[0].d.reject(new Error('x'));
  await tick();
  assert.deepEqual(t.favorites.ids(), []);
  assert.deepEqual(t.errors, []);
  assert.equal(t.favorites.toggle('174'), undefined);
});

test('a throwing onError does not stop later writes, and settled still resolves', async () => {
  const store = createStore(memoryBackend());
  const writes = [];
  const api = {
    favorites: async () => [],
    markFavorite: (pid, id) => { const d = deferred(); writes.push({ pid, id, d }); return d.promise; },
    unmarkFavorite: () => Promise.resolve(null),
  };
  const favorites = createFavorites({ api, store, onError: () => { throw new Error('callback'); } });
  await favorites.load('42');
  favorites.toggle('173');
  await tick();
  writes[0].d.reject(new Error('offline'));
  await tick();
  favorites.toggle('174');
  await tick();
  assert.equal(writes.length, 2, 'the second write is still sent');
  writes[1].d.resolve(null);
  await favorites.settled();
  assert.deepEqual(favorites.ids(), ['174']);
});

test('a write queued behind a slow one is still sent for its own profile after load() of another profile', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  t.favorites.toggle('174');
  await tick();
  await t.favorites.load('43');
  assert.deepEqual(t.favorites.ids(), []);
  t.writes[0].d.resolve(null);
  await tick();
  assert.equal(t.writes.length, 2, 'the queued write is sent');
  assert.deepEqual([t.writes[1].op, t.writes[1].pid, t.writes[1].id], ['mark', '42', '174']);
  t.writes[1].d.resolve(null);
  await t.favorites.settled();
  assert.deepEqual(t.favorites.ids(), []);
});

test('a write queued before reset() is never sent', async () => {
  const t = setup();
  await t.favorites.load('42');
  t.favorites.toggle('173');
  t.favorites.toggle('174');
  await tick();
  t.favorites.reset();
  t.writes[0].d.resolve(null);
  await t.favorites.settled();
  assert.equal(t.writes.length, 1);
});
