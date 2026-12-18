import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer, licenseHeaders, drmConfig, qualityConfig, highestVariant, SAVER_MAX_HEIGHT } from '../web/js/player.js';

function fakeShaka() {
  const shaka = {
    instances: [],
    polyfill: { installAll() {} },
    net: { NetworkingEngine: { RequestType: { LICENSE: 2, SEGMENT: 1 } } },
    util: { Error: { Code: { LOAD_INTERRUPTED: 7000 } } },
    Player: class {
      constructor() {
        this.filters = [];
        this.loads = [];
        this.configs = [];
        this.variantTracks = [];
        shaka.instances.push(this);
      }
      async attach(video) { this.video = video; }
      resetConfiguration() { this.configs.push('reset'); }
      configure(config) { this.configs.push(config); }
      getNetworkingEngine() { return { registerRequestFilter: (f) => this.filters.push(f) }; }
      addEventListener(name, f) { this.onError = f; }
      async load(uri, startTime) { this.loads.push(uri); this.startTime = startTime; }
      seekRange() { return this.range || { start: 0, end: 0 }; }
      async unload() { this.unloaded = true; }
      getVariantTracks() { return this.variantTracks; }
      getAudioLanguagesAndRoles() { return this.audioLangs || []; }
      selectAudioLanguage(lang) {
        if (this.failAudio) throw new Error('cannot switch');
        this.selectedAudio = lang;
      }
      selectVariantTrack(track, clearBuffer) { this.selected = [track.id, clearBuffer]; }
      getTextLanguages() { return this.textLangs || []; }
      selectTextLanguage(lang) { this.selectedText = lang; }
      setTextTrackVisibility(on) { this.textVisible = on; }
      isTextTrackVisible() { return Boolean(this.textVisible); }
      getTextTracks() { return (this.textLangs || []).map((language) => ({ language, active: language === this.selectedText })); }
    },
  };
  return shaka;
}

const video = { play: async () => {} };
const drmChannel = { id: '173', uri: 'https://cdn/tvp1.mpd', drm: 1, drmId: 'd173', licenseProxyUri: 'https://lic/proxy', preAuthTokenUri: 'https://lic/pre' };
const clearChannel = { id: '179', uri: 'https://cdn/polsat.mpd', drm: 0, drmId: '', licenseProxyUri: '', preAuthTokenUri: '' };

function fakeApi(preAuth = async () => ({ headerName: 'X-PreAuth', headerValue: 'pa' })) {
  const calls = [];
  return {
    calls,
    preAuth: async (channel) => { calls.push(channel.id); return preAuth(channel); },
    sessionToken: () => 'S',
    profileId: () => '42',
  };
}

test('licenseHeaders carries session, profile and the pre-auth header', () => {
  assert.deepEqual(licenseHeaders({ sessionToken: 'S', profileId: '42', preAuth: { headerName: 'X-A', headerValue: 'v' } }), {
    'Content-Type': 'application/octet-stream', Authorization: 'Bearer S', 'User-Profile-Id': '42', 'X-A': 'v',
  });
  assert.equal(licenseHeaders({ sessionToken: 'S', profileId: null, preAuth: null })['User-Profile-Id'], '1');
});

test('drmConfig uses Widevine only for DRM channels', () => {
  assert.deepEqual(drmConfig(drmChannel), {
    servers: { 'com.widevine.alpha': 'https://lic/proxy' },
    advanced: { 'com.widevine.alpha': { persistentStateRequired: true } },
  });
  assert.deepEqual(drmConfig(clearChannel), { servers: {} });
});

test('playing a DRM channel fetches pre-auth, configures Widevine and signs licence requests', async () => {
  const shaka = fakeShaka();
  const api = fakeApi();
  const player = createPlayer({ shaka, video, api });
  assert.equal(await player.play(drmChannel), true);
  const p = shaka.instances[0];
  assert.deepEqual(api.calls, ['173']);
  assert.deepEqual(p.loads, ['https://cdn/tvp1.mpd']);
  assert.deepEqual(p.configs, ['reset', { drm: drmConfig(drmChannel), preferredAudioLanguage: '', ...qualityConfig('auto') }]);
  const licence = { headers: {} };
  p.filters[0](2, licence);
  assert.equal(licence.headers['X-PreAuth'], 'pa');
  assert.equal(licence.headers.Authorization, 'Bearer S');
  const segment = { headers: {} };
  p.filters[0](1, segment);
  assert.deepEqual(segment.headers, {});
});

test('a channel without DRM skips pre-auth', async () => {
  const shaka = fakeShaka();
  const api = fakeApi();
  await createPlayer({ shaka, video, api }).play(clearChannel);
  assert.deepEqual(api.calls, []);
  assert.deepEqual(shaka.instances[0].loads, ['https://cdn/polsat.mpd']);
});

test('a newer play() supersedes one still waiting for pre-auth', async () => {
  const shaka = fakeShaka();
  let release;
  const api = fakeApi(() => new Promise((resolve) => { release = () => resolve({ headerName: 'X', headerValue: 'v' }); }));
  const player = createPlayer({ shaka, video, api });
  const first = player.play(drmChannel);
  await new Promise((r) => setImmediate(r));
  assert.equal(await player.play(clearChannel), true);
  release();
  assert.equal(await first, false);
  assert.equal(shaka.instances.length, 1);
  assert.deepEqual(shaka.instances[0].loads, ['https://cdn/polsat.mpd']);
});

test('tracks lists unique variant resolutions and stop unloads', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  assert.deepEqual(player.tracks(), []);
  await player.play(clearChannel);
  shaka.instances[0].variantTracks = [{ width: 960, height: 544 }, { width: 960, height: 544 }, { width: 480, height: 270 }];
  assert.deepEqual(player.tracks(), ['960x544', '480x270']);
  await player.stop();
  assert.equal(shaka.instances[0].unloaded, true);
});

test('a player that failed to start is created again on the next play', async () => {
  const shaka = fakeShaka();
  const realAttach = shaka.Player.prototype.attach;
  let failOnce = true;
  shaka.Player.prototype.attach = async function (v) {
    if (failOnce) { failOnce = false; throw new Error('attach failed'); }
    return realAttach.call(this, v);
  };
  const player = createPlayer({ shaka, video, api: fakeApi() });
  await assert.rejects(player.play(clearChannel), /attach failed/);
  assert.equal(await player.play(clearChannel), true);
  assert.equal(shaka.instances.length, 2);
  assert.deepEqual(shaka.instances[1].loads, ['https://cdn/polsat.mpd']);
});

test('a superseded play() whose pre-auth fails returns false instead of throwing', async () => {
  const shaka = fakeShaka();
  let fail;
  const api = fakeApi(() => new Promise((_, reject) => { fail = () => reject(new Error('preauth failed')); }));
  const player = createPlayer({ shaka, video, api });
  const first = player.play(drmChannel);
  await new Promise((r) => setImmediate(r));
  assert.equal(await player.play(clearChannel), true);
  fail();
  assert.equal(await first, false);
});

test('a pre-auth failure of the current play() is thrown to the caller', async () => {
  const api = fakeApi(async () => { throw new Error('preauth failed'); });
  await assert.rejects(createPlayer({ shaka: fakeShaka(), video, api }).play(drmChannel), /preauth failed/);
});

test('play() resolves after load even when video.play() never settles', async () => {
  const hangingVideo = { play: () => new Promise(() => {}) };
  const player = createPlayer({ shaka: fakeShaka(), video: hangingVideo, api: fakeApi() });
  assert.equal(await player.play(clearChannel), true);
});

test('onLoadStart runs after pre-auth, right before load(), only for the current play()', async () => {
  const shaka = fakeShaka();
  let release;
  const api = fakeApi(() => new Promise((resolve) => { release = () => resolve({ headerName: 'X', headerValue: 'v' }); }));
  const started = [];
  const player = createPlayer({
    shaka, video, api,
    onLoadStart: (channel) => started.push([channel.id, shaka.instances[0].loads.length]),
  });
  const first = player.play(drmChannel);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [], 'not during pre-auth');
  assert.equal(await player.play(clearChannel), true);
  release();
  assert.equal(await first, false);
  assert.deepEqual(started, [['179', 0]], 'once, for the current play, before its load');
});

test('qualityConfig maps the three qualities to Shaka settings', () => {
  assert.equal(SAVER_MAX_HEIGHT, 400);
  assert.deepEqual(qualityConfig('auto'), { abr: { enabled: true }, restrictions: { maxHeight: Infinity } });
  assert.deepEqual(qualityConfig('max'), { abr: { enabled: false }, restrictions: { maxHeight: Infinity } });
  assert.deepEqual(qualityConfig('saver'), { abr: { enabled: true }, restrictions: { maxHeight: 400 } });
});

test('highestVariant picks the most lines, then the highest bandwidth, in the given language', () => {
  const tracks = [
    { id: 1, height: 720, bandwidth: 3, language: 'pl' },
    { id: 2, height: 1080, bandwidth: 5, language: 'pl' },
    { id: 3, height: 1080, bandwidth: 6, language: 'pl' },
    { id: 4, height: 1080, bandwidth: 9, language: 'en' },
  ];
  assert.equal(highestVariant(tracks, 'pl').id, 3);
  assert.equal(highestVariant(tracks, 'en').id, 4);
  assert.equal(highestVariant(tracks, 'de').id, 4);
  assert.equal(highestVariant([], 'pl'), null);
});

test('play() sets the preferred audio language and the quality before load', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  player.setQuality('saver');
  await player.play(clearChannel, { audio: 'en' });
  assert.deepEqual(shaka.instances[0].configs, ['reset', { drm: { servers: {} }, preferredAudioLanguage: 'en', ...qualityConfig('saver') }]);
});

test('with the highest quality play() selects the largest variant of the playing language', async () => {
  const shaka = fakeShaka();
  shaka.Player.prototype.load = async function (uri) {
    this.loads.push(uri);
    this.variantTracks = [
      { id: 1, height: 540, bandwidth: 2, language: 'pl', active: true },
      { id: 2, height: 1080, bandwidth: 5, language: 'pl' },
      { id: 3, height: 1080, bandwidth: 9, language: 'en' },
    ];
  };
  const player = createPlayer({ shaka, video, api: fakeApi() });
  player.setQuality('max');
  await player.play(clearChannel);
  assert.deepEqual(shaka.instances[0].selected, [2, true]);
});

test('setQuality applies at once to the loaded stream', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  player.setQuality('auto'); // no player yet: only remembered
  await player.play(clearChannel);
  const p = shaka.instances[0];
  p.variantTracks = [{ id: 1, height: 540, bandwidth: 2, language: 'pl', active: true }, { id: 2, height: 1080, bandwidth: 5, language: 'pl' }];
  player.setQuality('max');
  assert.deepEqual(p.configs.at(-1), qualityConfig('max'));
  assert.deepEqual(p.selected, [2, true]);
  player.setQuality('saver');
  assert.deepEqual(p.configs.at(-1), qualityConfig('saver'));
});

test('audio: the languages, the current one and a switch', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  assert.deepEqual(player.audioLanguages(), []);
  assert.equal(player.currentAudio(), '');
  await player.play(clearChannel);
  const p = shaka.instances[0];
  p.audioLangs = [{ language: 'pl', role: 'main' }, { language: 'en', role: '' }, { language: 'pl', role: 'x' }];
  p.variantTracks = [{ id: 1, height: 540, language: 'pl', active: true }, { id: 2, height: 540, language: 'en' }];
  assert.deepEqual(player.audioLanguages(), ['pl', 'en']);
  assert.equal(player.currentAudio(), 'pl');
  player.selectAudio('en');
  assert.equal(p.selectedAudio, 'en');
});

test('with the highest quality an audio switch keeps the largest variant of the new language', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  await player.play(clearChannel);
  const p = shaka.instances[0];
  p.variantTracks = [
    { id: 1, height: 1080, bandwidth: 5, language: 'pl', active: true },
    { id: 2, height: 540, bandwidth: 2, language: 'en' },
    { id: 3, height: 1080, bandwidth: 5, language: 'en' },
  ];
  player.setQuality('max');
  player.selectAudio('en');
  assert.deepEqual(p.selected, [3, true]);
});

test('selectAudio throws without a player and when Shaka refuses', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  assert.throws(() => player.selectAudio('en'));
  await player.play(clearChannel);
  shaka.instances[0].failAudio = true;
  assert.throws(() => player.selectAudio('en'), /cannot switch/);
});

test('subtitles: shown on play only in a language the stream has; switched and hidden on demand', async () => {
  const shaka = fakeShaka();
  const player = createPlayer({ shaka, video, api: fakeApi() });
  assert.deepEqual(player.textLanguages(), []);
  assert.throws(() => player.selectText('pl'));
  await player.play(clearChannel, { subtitles: 'pl' });
  const p = shaka.instances[0];
  assert.equal(p.textVisible, false, 'the stream has no subtitles yet');
  p.textLangs = ['pl', 'en'];
  await player.play(clearChannel, { subtitles: 'en' });
  assert.equal(p.selectedText, 'en');
  assert.equal(player.currentText(), 'en');
  await player.play(clearChannel, { subtitles: 'de' });
  assert.equal(player.currentText(), '', 'a language the channel lacks shows none');
  player.selectText('pl');
  assert.equal(player.currentText(), 'pl');
  player.selectText('');
  assert.equal(player.currentText(), '');
  assert.deepEqual(player.textLanguages(), ['pl', 'en']);
});

test('the archive: play() from a start time, seeking inside the recording, pause and the position', async () => {
  const shaka = fakeShaka();
  const v = { currentTime: 0, paused: false, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  const player = createPlayer({ shaka, video: v, api: { preAuth: async () => null, sessionToken: () => 's', profileId: () => 1 } });
  await player.play(clearChannel, { startTime: 120 });
  const p = shaka.instances[0];
  assert.equal(p.startTime, 120);
  p.range = { start: 10, end: 610 };
  v.currentTime = 100;
  player.seekBy(30);
  assert.equal(v.currentTime, 130);
  player.seekBy(-500);
  assert.equal(v.currentTime, 10, 'not before the recording');
  player.seekBy(9999);
  assert.equal(v.currentTime, 609, 'not past its end');
  assert.deepEqual(player.position(), { pos: 599, duration: 600, paused: false });
  assert.equal(player.togglePause(), true);
  assert.equal(player.togglePause(), false);
});
