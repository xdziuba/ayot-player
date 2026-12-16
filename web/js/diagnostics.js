// The "Informacje" screen: what the app knows about itself and the device. It is built only from the named fields
// below, so it can never show the e-mail, tokens, the device or profile id, or stream addresses. Nothing is sent.
import { serviceCodeOf } from './recovery.js';
import { formatTime } from './epg.js';

export const APP_NAME = 'Ayot Player';
const WIDEVINE = 'com.widevine.alpha';
const UNKNOWN = '—';

export function parseUserAgent(userAgent) {
  const ua = String(userAgent || '');
  const android = /Android ([\d.]+)/.exec(ua);
  const model = /Android [\d.]+; ([^;)]+)/.exec(ua);
  const webview = /Chrome\/([\d.]+)/.exec(ua);
  const name = model ? model[1].replace(/\s+Build\/.*$/, '').trim() : '';
  return {
    android: android ? android[1] : '',
    model: name === 'wv' ? '' : name,
    webview: webview ? webview[1] : '',
  };
}

// '<kind> <Shaka code>/<service code> (HH:MM)', e.g. 'restricted 6007/19 (21:04)'; '-' for a code the error lacks.
export function errorSummary(kind, error, atMs) {
  const shaka = error && Number.isInteger(error.code) && error.code >= 1000 ? error.code : '-';
  const service = serviceCodeOf(error) ?? '-';
  return `${kind} ${shaka}/${service} (${formatTime(atMs)})`;
}

// L1 when Widevine decrypts in secure hardware, L3 in software only, 'brak' without Widevine.
export async function widevineLevel(requestAccess) {
  if (typeof requestAccess !== 'function') return 'brak';
  const config = (robustness) => [{
    initDataTypes: ['cenc'],
    videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness }],
  }];
  try {
    await requestAccess(WIDEVINE, config('HW_SECURE_ALL'));
    return 'L1';
  } catch {
    // no secure hardware path: try software
  }
  try {
    await requestAccess(WIDEVINE, config('SW_SECURE_CRYPTO'));
    return 'L3';
  } catch {
    return 'brak';
  }
}

// What the page can read about the device (`win` is the window). Never reads storage.
export async function deviceFacts(win) {
  const nav = win.navigator;
  const access = nav.requestMediaKeySystemAccess ? (keySystem, config) => nav.requestMediaKeySystemAccess(keySystem, config) : null;
  const ratio = win.devicePixelRatio || 1;
  return {
    appVersion: win.TvShell && win.TvShell.appVersion ? String(win.TvShell.appVersion()) : '',
    userAgent: nav.userAgent,
    widevine: await widevineLevel(access),
    screen: { width: Math.round(win.screen.width * ratio), height: Math.round(win.screen.height * ratio) },
  };
}

export function aboutLines({ appVersion, userAgent, widevine, screen, channels, lastError }) {
  const ua = parseUserAgent(userAgent);
  const or = (value) => (value === '' || value == null ? UNKNOWN : String(value));
  return [
    ['Aplikacja', `${APP_NAME} ${or(appVersion)}`],
    ['Android', or(ua.android)],
    ['Urządzenie', or(ua.model)],
    ['WebView', or(ua.webview)],
    ['Widevine', or(widevine)],
    ['Ekran', screen ? `${screen.width}×${screen.height}` : UNKNOWN],
    ['Kanały', channels ? `${channels.visible} / ${channels.total}` : UNKNOWN],
    ['Ostatni błąd', lastError || 'brak'],
  ];
}
