import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareVersions, notesText, parseRelease, newerRelease, createUpdateChecker,
  RELEASES_API, DOWNLOAD_PREFIX, MAX_APK_BYTES, FIRST_CHECK_MS, CHECK_EVERY_MS,
} from '../web/js/updates.js';

const release = (over = {}) => ({
  tag_name: 'v1.2.0',
  body: '## Nowe\n- Logowanie telefonem\n- **Szybsze** przełączanie\n',
  draft: false,
  prerelease: false,
  assets: [{ name: 'ayot-player-1.2.0.apk', size: 4_000_000, browser_download_url: `${DOWNLOAD_PREFIX}v1.2.0/ayot-player-1.2.0.apk` }],
  ...over,
});
const answer = (status, json) => async (url, init) => ({ status, ok: status >= 200 && status < 300, json: async () => json, url, init });

test('versions compare by number, not by text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('0.9.0', '1.0.0'), -1);
  assert.equal(compareVersions('0.0.0-dev', '1.0.0'), null);
  assert.equal(compareVersions('', '1.0.0'), null);
});

test('release notes become plain lines', () => {
  assert.equal(notesText('## Nowe\n- jeden\n* dwa\n\n\n\nZobacz [opis](https://x.y) i `kod`, **ważne**'),
    'Nowe\n• jeden\n• dwa\n\nZobacz opis i kod, ważne');
  assert.equal(notesText(null), '');
  assert.equal(notesText('x'.repeat(5000)).length, 4000);
});

test('a release with this project\'s APK is read; anything else is ignored', () => {
  assert.deepEqual(parseRelease(release()), {
    version: '1.2.0',
    notes: 'Nowe\n• Logowanie telefonem\n• Szybsze przełączanie',
    url: `${DOWNLOAD_PREFIX}v1.2.0/ayot-player-1.2.0.apk`,
    size: 4_000_000,
  });
  assert.equal(parseRelease(release({ tag_name: '1.2.0' })), null);
  assert.equal(parseRelease(release({ draft: true })), null);
  assert.equal(parseRelease(release({ prerelease: true })), null);
  assert.equal(parseRelease(release({ assets: [] })), null);
  const asset = (a) => release({ assets: [{ name: 'a.apk', size: 10, browser_download_url: `${DOWNLOAD_PREFIX}v1.2.0/a.apk`, ...a }] });
  assert.equal(parseRelease(asset({ browser_download_url: 'https://evil.example/v1.2.0/a.apk' })), null);
  assert.equal(parseRelease(asset({ browser_download_url: `${DOWNLOAD_PREFIX}v1.1.0/a.apk` })), null, 'another version\'s file');
  assert.equal(parseRelease(asset({ browser_download_url: `${DOWNLOAD_PREFIX}v1.2.0/../x/a.apk` })), null);
  assert.equal(parseRelease(asset({ size: MAX_APK_BYTES + 1 })), null);
  assert.equal(parseRelease(asset({ size: 0 })), null);
  assert.equal(parseRelease(null), null);
});

test('newerRelease asks the public API without credentials and keeps only a newer version', async () => {
  const seen = [];
  const fetchFn = async (url, init) => { seen.push({ url, init }); return answer(200, release())(); };
  assert.equal((await newerRelease(fetchFn, '1.1.9')).version, '1.2.0');
  assert.equal(await newerRelease(fetchFn, '1.2.0'), null);
  assert.equal(seen[0].url, RELEASES_API);
  assert.equal(seen[0].init.credentials, 'omit');
  assert.equal(await newerRelease(answer(404, {}), '1.0.0'), null);
  await assert.rejects(newerRelease(answer(500, {}), '1.0.0'));
});

function fakeTimers() {
  const pending = [];
  return {
    pending,
    setTimer: (fn, ms) => { const t = { fn, ms }; pending.push(t); return t; },
    clearTimer: (t) => { const i = pending.indexOf(t); if (i >= 0) pending.splice(i, 1); },
    async fire() { const t = pending.shift(); await t.fn(); },
  };
}

test('the checker looks after start, then daily, and offers a version once per run', async () => {
  const timers = fakeTimers();
  const found = [];
  const checker = createUpdateChecker({ fetchFn: answer(200, release()), currentVersion: '1.0.0', onFound: (r) => found.push(r.version), ...timers });
  checker.start();
  checker.start(); // a second start (login again) does not add a timer
  assert.deepEqual(timers.pending.map((t) => t.ms), [FIRST_CHECK_MS]);
  await timers.fire();
  assert.deepEqual(found, ['1.2.0']);
  assert.deepEqual(timers.pending.map((t) => t.ms), [CHECK_EVERY_MS]);
  await timers.fire();
  assert.deepEqual(found, ['1.2.0'], 'Później: not offered again in this run');
  checker.stop();
  assert.equal(timers.pending.length, 0);
});

test('a failed quiet check stays quiet and tries again the next day', async () => {
  const timers = fakeTimers();
  const checker = createUpdateChecker({ fetchFn: async () => { throw new TypeError('offline'); }, currentVersion: '1.0.0', onFound: () => assert.fail(), ...timers });
  checker.start();
  await timers.fire();
  assert.deepEqual(timers.pending.map((t) => t.ms), [CHECK_EVERY_MS]);
});

test('a development build never looks by itself, but the settings button works', async () => {
  const timers = fakeTimers();
  const checker = createUpdateChecker({ fetchFn: answer(200, release()), currentVersion: '0.0.0-dev', onFound: () => assert.fail(), ...timers });
  checker.start();
  assert.equal(timers.pending.length, 0);
  assert.equal((await checker.checkNow()).version, '1.2.0');
});

test('checkNow offers even a version shown before and says null when up to date', async () => {
  const checker = createUpdateChecker({ fetchFn: answer(200, release()), currentVersion: '1.2.0', onFound: () => {} });
  assert.equal(await checker.checkNow(), null);
  await assert.rejects(createUpdateChecker({ fetchFn: answer(503, {}), currentVersion: '1.0.0', onFound: () => {} }).checkNow());
});
