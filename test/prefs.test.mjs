import test from 'node:test';
import assert from 'node:assert/strict';
import { readPrefs, startChannelId, QUALITIES } from '../web/js/prefs.js';

const DEFAULTS = { quality: 'auto', startChannel: 'last', hideHomeOnly: false, filter: 'all', audio: {}, subtitles: '', radioFavorites: [] };

test('readPrefs gives defaults for missing, broken or unknown values', () => {
  assert.deepEqual(QUALITIES, ['auto', 'max', 'saver']);
  assert.deepEqual(readPrefs(undefined), DEFAULTS);
  assert.deepEqual(readPrefs([]), DEFAULTS);
  assert.deepEqual(readPrefs({ quality: 'ultra', startChannel: 5, hideHomeOnly: 'yes', filter: 'bogus', audio: [] }), DEFAULTS);
});

test('readPrefs keeps valid values', () => {
  assert.deepEqual(
    readPrefs({ quality: 'saver', startChannel: '173', hideHomeOnly: true, filter: 'cat:13', audio: { 173: 'en', 174: '', 175: 3 }, subtitles: 'pl', radioFavorites: ['63204', 5] }),
    { quality: 'saver', startChannel: '173', hideHomeOnly: true, filter: 'cat:13', audio: { 173: 'en' }, subtitles: 'pl', radioFavorites: ['63204'] },
  );
  assert.equal(readPrefs({ filter: 'fav' }).filter, 'fav');
  assert.equal(readPrefs({ quality: 'max' }).quality, 'max');
});

test('readPrefs returns a fresh audio map each time', () => {
  readPrefs({}).audio.x = 'en';
  assert.deepEqual(readPrefs({}).audio, {});
});

test('startChannelId uses the chosen channel while it is on the list, else the last watched', () => {
  const has = (id) => id === '173';
  assert.equal(startChannelId(readPrefs({ startChannel: '173' }), has, '1'), '173');
  assert.equal(startChannelId(readPrefs({ startChannel: '999' }), has, '1'), '1');
  assert.equal(startChannelId(readPrefs({}), has, '1'), '1');
});
