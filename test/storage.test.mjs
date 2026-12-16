import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, KEYS } from '../web/js/storage.js';

function memoryBackend() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('tokens are stored under the same keys as the service web player', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  store.setTokens('T', 'R');
  assert.equal(backend.map.get('dottv: sessionToken'), 'T');
  assert.equal(backend.map.get('dottv: refreshToken'), 'R');
  assert.equal(store.session, 'T');
  assert.equal(store.refresh, 'R');
  store.clearTokens();
  assert.equal(store.session, null);
  assert.equal(store.refresh, null);
});

test('deviceId is generated once and then reused', () => {
  const backend = memoryBackend();
  let n = 0;
  const store = createStore(backend, () => `uuid-${++n}`);
  assert.equal(store.deviceId(), 'uuid-1');
  assert.equal(store.deviceId(), 'uuid-1');
  assert.equal(backend.map.get(KEYS.deviceId), 'uuid-1');
  assert.equal(KEYS.deviceId, 'device_id');
});

test('profileId and lastChannelId are kept as strings', () => {
  const store = createStore(memoryBackend());
  assert.equal(store.profileId, null);
  store.profileId = 75586;
  store.lastChannelId = 173;
  assert.equal(store.profileId, '75586');
  assert.equal(store.lastChannelId, '173');
});

test('cachedChannels round-trips and ignores corrupted data', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  assert.equal(store.cachedChannels, null);
  store.cachedChannels = [{ id: '1', name: 'A' }];
  assert.deepEqual(store.cachedChannels, [{ id: '1', name: 'A' }]);
  backend.map.set(KEYS.channels, '{broken');
  assert.equal(store.cachedChannels, null);
});

test('clearing profileId or lastChannelId removes the key instead of storing "null"', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  store.profileId = 75586;
  store.lastChannelId = 173;
  store.profileId = null;
  store.lastChannelId = undefined;
  assert.equal(backend.map.has(KEYS.profileId), false);
  assert.equal(backend.map.has(KEYS.lastChannel), false);
  assert.equal(store.profileId, null);
  assert.equal(store.lastChannelId, null);
  store.lastChannelId = null;
  assert.equal(backend.map.has(KEYS.lastChannel), false);
});

test('prefs round-trip as an object; missing, broken or non-object data gives an empty object', () => {
  const backend = memoryBackend();
  const store = createStore(backend);
  assert.deepEqual(store.prefs, {});
  store.prefs = { quality: 'max' };
  assert.equal(backend.map.get(KEYS.prefs), '{"quality":"max"}');
  assert.deepEqual(store.prefs, { quality: 'max' });
  backend.map.set(KEYS.prefs, '{broken');
  assert.deepEqual(store.prefs, {});
  backend.map.set(KEYS.prefs, '[1,2]');
  assert.deepEqual(store.prefs, {});
});

test('favorites are kept per profile as strings', () => {
  const store = createStore(memoryBackend());
  assert.equal(store.favorites('42'), null);
  store.setFavorites('42', [173, '174']);
  store.setFavorites(7, ['1']);
  assert.deepEqual(store.favorites(42), ['173', '174']);
  assert.deepEqual(store.favorites('7'), ['1']);
});

test('clearAccount removes the session, profile, channel list and favourites but keeps device settings', () => {
  const backend = memoryBackend();
  const store = createStore(backend, () => 'dev');
  store.setTokens('T', 'R');
  store.profileId = 42;
  store.cachedChannels = [{ id: '1' }];
  store.setFavorites('42', ['1']);
  store.lastChannelId = 1;
  store.prefs = { quality: 'max' };
  store.deviceId();
  store.clearAccount();
  assert.deepEqual([...backend.map.keys()].sort(), [KEYS.deviceId, KEYS.lastChannel, KEYS.prefs].sort());
});
