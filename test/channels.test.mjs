import test from 'node:test';
import assert from 'node:assert/strict';
import { playableChannels, resolveIcon, stepId, startChannel } from '../web/js/channels.js';

const raw = [
  { id: 173, lcn: 1, name: 'TVP1 HD', origin: 2, service: 1, drm: 1, isAvailable: 1, uri: 'u1', drmId: 'd1', licenseProxyUri: 'l1', preAuthTokenUri: 'p1', icon: 'https://x/1.png' },
  { id: 179, lcn: 3, name: 'Polsat', origin: 2, service: 1, drm: 0, isAvailable: 1, uri: 'u3' },
  { id: 174, lcn: 2, name: 'TVP2 HD', origin: 2, service: 1, drm: 1, isAvailable: 1, uri: 'u2' },
  { id: 900, lcn: 4, name: 'DVB only', origin: 0, service: 1, drm: 0, isAvailable: 1, uri: 'x' },
  { id: 901, lcn: 5, name: 'Radio', origin: 2, service: 2, drm: 0, isAvailable: 1, uri: 'x' },
  { id: 902, lcn: 6, name: 'CAS', origin: 2, service: 1, drm: 2, isAvailable: 1, uri: 'x' },
  { id: 903, lcn: 7, name: 'Not in package', origin: 2, service: 1, drm: 0, isAvailable: 0, uri: 'x' },
  null,
];

test('playableChannels keeps OTT TV channels without DRM or with Widevine, sorted by number', () => {
  const list = playableChannels(raw);
  assert.deepEqual(list.map((c) => c.id), ['173', '174', '179']);
  assert.deepEqual(list[0], {
    id: '173', lcn: 1, name: 'TVP1 HD', icon: 'https://x/1.png', uri: 'u1',
    drm: 1, drmId: 'd1', licenseProxyUri: 'l1', preAuthTokenUri: 'p1', homeOnly: false, categories: [],
  });
  assert.deepEqual(list[2], {
    id: '179', lcn: 3, name: 'Polsat', icon: '', uri: 'u3',
    drm: 0, drmId: '', licenseProxyUri: '', preAuthTokenUri: '', homeOnly: false, categories: [],
  });
});

test('playableChannels tolerates a missing list', () => {
  assert.deepEqual(playableChannels(undefined), []);
});

test('playableChannels marks channels limited to the operator network and reads their categories', () => {
  const [c] = playableChannels([{
    id: 201, lcn: 420, name: 'Sport', origin: 2, service: 1, drm: 1, isAvailable: 1, uri: 'u',
    presentation_details: 'inside', extendedList: [{ id: '13', name: 'Sport', pos: '7' }, null, { name: 'no id' }],
  }]);
  assert.equal(c.homeOnly, true);
  assert.deepEqual(c.categories, [{ id: '13', name: 'Sport', pos: 7 }]);
  const [d] = playableChannels([{
    id: 1, lcn: 1, name: 'A', origin: 2, service: 1, drm: 0, isAvailable: 1, uri: 'u',
    presentation_details: 'outside', extendedList: 'x',
  }]);
  assert.equal(d.homeOnly, false);
  assert.deepEqual(d.categories, []);
});

test('stepId moves forward and backward with wrap-around', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(stepId(ids, 'a', 1), 'b');
  assert.equal(stepId(ids, 'c', 1), 'a');
  assert.equal(stepId(ids, 'a', -1), 'c');
  assert.equal(stepId(ids, 'b', -1), 'a');
});

test('stepId from an unknown or missing id returns the first id', () => {
  assert.equal(stepId(['a', 'b'], 'zzz', 1), 'a');
  assert.equal(stepId(['a', 'b'], null, -1), 'a');
});

test('stepId on an empty list returns null', () => {
  assert.equal(stepId([], 'a', 1), null);
});

test('startChannel prefers the last watched channel, else the first', () => {
  const list = playableChannels(raw);
  assert.equal(startChannel(list, '174').id, '174');
  assert.equal(startChannel(list, 'gone').id, '173');
  assert.equal(startChannel(list, null).id, '173');
  assert.equal(startChannel([], '1'), null);
});

test('resolveIcon makes root-relative icons absolute on the site origin and keeps others', () => {
  assert.equal(resolveIcon('/logo/1.png', 'https://site.example.test'), 'https://site.example.test/logo/1.png');
  assert.equal(resolveIcon('https://cdn.example.test/1.png', 'https://site.example.test'), 'https://cdn.example.test/1.png');
  assert.equal(resolveIcon('//evil.example/x.png', 'https://site.example.test'), '//evil.example/x.png');
  assert.equal(resolveIcon('/logo/1.png', ''), '/logo/1.png');
  assert.equal(resolveIcon(undefined, 'https://site.example.test'), '');
});

test('playableChannels resolves icons with the site origin', () => {
  const [c] = playableChannels([{ id: 1, lcn: 1, name: 'A', origin: 2, service: 1, drm: 0, isAvailable: 1, uri: 'u', icon: '/l.png' }], { siteOrigin: 'https://site.example.test' });
  assert.equal(c.icon, 'https://site.example.test/l.png');
});
