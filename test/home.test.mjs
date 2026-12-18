import test from 'node:test';
import assert from 'node:assert/strict';
import { homeChannels, watchNextEntry, launchAction } from '../web/js/home.js';

const H = 3600000;
const NOW = Date.UTC(2026, 11, 18, 12);
const byId = new Map([['1', { id: '1', name: 'Jeden', icon: 'https://i/1.png' }], ['2', { id: '2', name: 'Dwa', icon: '' }]]);

test('home row: the favourites on the list, in order, with what is on now', () => {
  const epg = new Map([['2', [{ id: 'p', title: 'Wiadomości', start: NOW - H, end: NOW + H }]]]);
  assert.deepEqual(homeChannels({ favorites: ['2', 'x', '1'], byId, epg, nowMs: NOW }), [
    { id: '2', name: 'Dwa', icon: '', now: 'Wiadomości' },
    { id: '1', name: 'Jeden', icon: 'https://i/1.png', now: '' },
  ]);
});

test('watch next: the programme, its channel and where it stopped', () => {
  const archive = { channelId: '1', id: '77', title: 'Film', start: NOW - 2 * H, end: NOW - H };
  assert.deepEqual(watchNextEntry({ archive, channel: byId.get('1'), pos: 120, duration: 3600 }),
    { channelId: '1', id: '77', title: 'Film', start: NOW - 2 * H, end: NOW - H, channelName: 'Jeden', icon: 'https://i/1.png', pos: 120, duration: 3600 });
});

test('launch: a channel tile, an archive tile, one past the archive, and junk', () => {
  const ctx = { hasChannel: (id) => byId.has(id), nowMs: NOW };
  assert.deepEqual(launchAction('{"channel":"2"}', ctx), { channel: '2' });
  const entry = { channelId: '1', id: 77, title: 'Film', start: NOW - 2 * H, end: NOW - H, pos: 120 };
  assert.deepEqual(launchAction(JSON.stringify({ archive: entry }), ctx),
    { archive: { id: '77', title: 'Film', start: NOW - 2 * H, end: NOW - H, catchup: true }, channelId: '1', pos: 120 });
  const old = { ...entry, start: NOW - 9 * 24 * H, end: NOW - 9 * 24 * H + H };
  assert.deepEqual(launchAction(JSON.stringify({ archive: old }), ctx), { gone: true, channelId: '1' });
  for (const junk of ['', '{}', 'nie json', '{"channel":"9"}', '{"archive":{"channelId":"9"}}']) assert.equal(launchAction(junk, ctx), null, junk);
});
