import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveProductId, archiveSource, inArchive, ARCHIVE_MS } from '../web/js/archive.js';
import { parseEpg } from '../web/js/epg.js';

test('the EPG marks programmes in the archive; one plays as cutv:<its id>', () => {
  const epg = parseEpg([{ channelId: 35, programs: [{ i: 851089359, s: 100, e: 15, n: 'Wydarzenia', c: 1 }, { i: 7, s: 1000, e: 5, n: 'X', c: 0 }] }]);
  const [a, b] = epg.get('35');
  assert.equal(a.catchup, true);
  assert.equal(b.catchup, false);
  assert.equal(archiveProductId(a), 'cutv:851089359');
});

test("inArchive: marked, already begun and within the archive's reach", () => {
  const now = 10 * ARCHIVE_MS;
  const p = (start, catchup = true) => ({ start, end: start + 1000, catchup });
  assert.equal(inArchive(p(now - 5000), now), true);
  assert.equal(inArchive(p(now - 5000, false), now), false);
  assert.equal(inArchive(p(now + 5000), now), false, 'not yet begun');
  assert.equal(inArchive(p(now - ARCHIVE_MS - 1), now), false, 'too old');
  assert.equal(inArchive(null, now), false);
});

test("archiveSource puts the archive's stream and DRM in place of the live ones", () => {
  const channel = { id: '35', name: 'K', uri: 'live.mpd', drm: 1, drmId: 'old', licenseProxyUri: 'l0', preAuthTokenUri: 'p0' };
  const src = archiveSource(channel, { uri: 'https://cdn/cutv/x.mpd', drmInfo: { drmSystem: 1, drmId: '146', licenseProxyUri: 'l1', preAuthTokenUri: 'p1' } });
  assert.deepEqual(src, { id: '35', name: 'K', uri: 'https://cdn/cutv/x.mpd', drm: 1, drmId: '146', licenseProxyUri: 'l1', preAuthTokenUri: 'p1', preAuthType: 'CUTV' });
  assert.throws(() => archiveSource(channel, { drmInfo: {} }), /no uri/);
});
