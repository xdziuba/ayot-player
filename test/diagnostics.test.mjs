import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUserAgent, errorSummary, widevineLevel, deviceFacts, aboutLines, APP_NAME } from '../web/js/diagnostics.js';
import { serviceCodeOf } from '../web/js/recovery.js';
import { ApiError } from '../web/js/api.js';

const UA = 'Mozilla/5.0 (Linux; Android 10; Box 4K Build/QP1A.190711.020; wv) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Version/4.0 Chrome/158.0.7400.12 Mobile Safari/537.36';
const at = new Date(2026, 11, 7, 21, 4).getTime();

test('parseUserAgent reads the Android version, the model and the WebView version', () => {
  assert.deepEqual(parseUserAgent(UA), { android: '10', model: 'Box 4K', webview: '158.0.7400.12' });
  assert.deepEqual(parseUserAgent('Mozilla/5.0 (X11; Linux x86_64)'), { android: '', model: '', webview: '' });
  assert.deepEqual(parseUserAgent(undefined), { android: '', model: '', webview: '' });
});

test('serviceCodeOf is exported for the error summary', () => {
  assert.equal(serviceCodeOf({ serviceCode: 19 }), 19);
});

test('errorSummary gives the kind, the Shaka code and the service code with the time', () => {
  const wrapped = { code: 6007, data: [{ code: 1001, data: ['https://lic.example.test/x', 442, '{"errorCode":19}'] }] };
  assert.equal(errorSummary('restricted', wrapped, at), 'restricted 6007/19 (21:04)');
  assert.equal(errorSummary('refused', new ApiError(403, 'GET x -> 403', { serviceCode: 7 }), at), 'refused -/7 (21:04)');
  assert.equal(errorSummary('offline', new TypeError('fetch failed'), at), 'offline -/- (21:04)');
  assert.equal(errorSummary('retryable', undefined, at), 'retryable -/- (21:04)');
});

test('widevineLevel: L1 with hardware security, L3 with software only, brak without Widevine', async () => {
  const seen = [];
  const hardware = async (keySystem, config) => { seen.push([keySystem, config[0].videoCapabilities[0].robustness]); };
  assert.equal(await widevineLevel(hardware), 'L1');
  assert.deepEqual(seen, [['com.widevine.alpha', 'HW_SECURE_ALL']]);
  const software = async (keySystem, config) => {
    if (config[0].videoCapabilities[0].robustness === 'HW_SECURE_ALL') throw new Error('unsupported');
  };
  assert.equal(await widevineLevel(software), 'L3');
  assert.equal(await widevineLevel(async () => { throw new Error('unsupported'); }), 'brak');
  assert.equal(await widevineLevel(null), 'brak');
});

test('deviceFacts reads the shell version, the user agent, Widevine and the screen in device pixels', async () => {
  const win = {
    TvShell: { appVersion: () => '1.0' },
    navigator: { userAgent: UA, requestMediaKeySystemAccess: async () => ({}) },
    screen: { width: 960, height: 540 },
    devicePixelRatio: 2,
  };
  assert.deepEqual(await deviceFacts(win), { appVersion: '1.0', userAgent: UA, widevine: 'L1', screen: { width: 1920, height: 1080 } });
  const bare = await deviceFacts({ navigator: { userAgent: 'x' }, screen: { width: 1280, height: 720 }, devicePixelRatio: 1 });
  assert.deepEqual(bare, { appVersion: '', userAgent: 'x', widevine: 'brak', screen: { width: 1280, height: 720 } });
});

test('aboutLines lists the allowed facts in a fixed order', () => {
  const lines = aboutLines({
    appVersion: '1.0', userAgent: UA, widevine: 'L1', screen: { width: 1920, height: 1080 },
    channels: { visible: 32, total: 41 }, lastError: 'refused 6007/19 (21:04)',
  });
  assert.deepEqual(lines, [
    ['Aplikacja', `${APP_NAME} 1.0`],
    ['Android', '10'],
    ['Urządzenie', 'Box 4K'],
    ['WebView', '158.0.7400.12'],
    ['Widevine', 'L1'],
    ['Ekran', '1920×1080'],
    ['Kanały', '32 / 41'],
    ['Ostatni błąd', 'refused 6007/19 (21:04)'],
  ]);
  assert.equal(APP_NAME, 'Ayot Player');
});

test('aboutLines shows a dash for unknown facts and brak without an error', () => {
  const lines = aboutLines({ appVersion: '', userAgent: '', widevine: 'brak', screen: null, channels: null, lastError: '' });
  assert.deepEqual(lines.map(([, v]) => v), [`${APP_NAME} —`, '—', '—', '—', 'brak', '—', '—', 'brak']);
});

test('aboutLines never shows a secret, whatever it is given', () => {
  const secrets = ['tok-123-SECRET', 'jan@example.test', 'dev-uuid-42', 'profile-75586', 'https://cdn.example.test/live.mpd'];
  const leaky = { code: 1001, data: [`${secrets[4]}?t=${secrets[0]}`, 403, JSON.stringify({ errorCode: 5, email: secrets[1] })] };
  const lines = aboutLines({
    appVersion: '1.0', userAgent: UA, widevine: 'L1', screen: { width: 1920, height: 1080 },
    channels: { visible: 1, total: 1 }, lastError: errorSummary('refused', leaky, at),
    // what a careless caller might add:
    sessionToken: secrets[0], email: secrets[1], deviceId: secrets[2], profileId: secrets[3], uri: secrets[4],
  });
  const text = JSON.stringify(lines);
  for (const s of secrets) assert.ok(!text.includes(s), `leaked ${s}`);
  assert.ok(text.includes('refused 1001/5'));
});

test('parseUserAgent gives no model for the bare "wv" marker', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 10; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.0.0 Safari/537.36';
  assert.deepEqual(parseUserAgent(ua), { android: '10', model: '', webview: '158.0.0.0' });
});
