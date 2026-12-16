// New versions from the project's GitHub releases: what the latest release is, and when to look.
// Reads only the public release (no token, nothing about the device); the shell downloads and installs.

export const RELEASES_API = 'https://api.github.com/repos/xdziuba/ayot-player/releases/latest';
export const DOWNLOAD_PREFIX = 'https://github.com/xdziuba/ayot-player/releases/download/';
export const MAX_APK_BYTES = 100 * 1024 * 1024; // the shell enforces the same limit
export const FIRST_CHECK_MS = 30 * 1000; // after playback started
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const MAX_NOTES = 4000;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

// 1 when a is newer than b, -1 when older, 0 when equal; null when either is not X.Y.Z.
export function compareVersions(a, b) {
  const x = VERSION.exec(String(a));
  const y = VERSION.exec(String(b));
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i += 1) {
    if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]) ? 1 : -1;
  }
  return 0;
}

// GitHub's release notes (Markdown) as plain lines for the TV.
export function notesText(markdown) {
  const text = String(markdown || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*[-*+]\s+/, '• ')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/`([^`]*)`/g, '$1')
      .trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > MAX_NOTES ? `${text.slice(0, MAX_NOTES - 1)}…` : text;
}

// { version, notes, url, size } of a release that carries an APK of this project, or null.
export function parseRelease(json) {
  if (!json || typeof json !== 'object' || json.draft || json.prerelease) return null;
  const tag = /^v(\d+\.\d+\.\d+)$/.exec(String(json.tag_name || ''));
  if (!tag) return null;
  const version = tag[1];
  const assets = Array.isArray(json.assets) ? json.assets : [];
  const apk = assets.find((a) => a && /\.apk$/.test(String(a.name || '')));
  if (!apk) return null;
  const url = String(apk.browser_download_url || '');
  const size = Number(apk.size);
  if (!url.startsWith(`${DOWNLOAD_PREFIX}v${version}/`) || url.includes('..') || !/\.apk$/.test(url)) return null;
  if (!Number.isInteger(size) || size <= 0 || size > MAX_APK_BYTES) return null;
  return { version, notes: notesText(json.body), url, size };
}

// The latest release newer than `current`, or null. Throws when GitHub cannot be asked (offline, error).
export async function newerRelease(fetchFn, current) {
  const res = await fetchFn(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store' });
  if (res.status === 404) return null; // no release yet (or the repository is not public)
  if (!res.ok) throw new Error(`releases: HTTP ${res.status}`);
  const release = parseRelease(await res.json());
  return release && compareVersions(release.version, current) === 1 ? release : null;
}

// Looks for a new version FIRST_CHECK_MS after start() and then every CHECK_EVERY_MS, quietly; offers each version
// once per run (Później hides it until the app starts again). checkNow() is the settings' button: it always offers.
export function createUpdateChecker({ fetchFn, currentVersion, onFound, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const offered = new Set();
  let timer = null;
  const dev = compareVersions(currentVersion, '0.0.0') === null; // a development build (e.g. 0.0.0-dev) never looks itself

  async function quietCheck() {
    timer = setTimer(quietCheck, CHECK_EVERY_MS);
    try {
      const release = await newerRelease(fetchFn, currentVersion);
      if (release && !offered.has(release.version)) {
        offered.add(release.version);
        onFound(release);
      }
    } catch {
      // offline or GitHub unavailable: try again at the next check
    }
  }

  return {
    start() {
      if (dev || timer !== null) return;
      timer = setTimer(quietCheck, FIRST_CHECK_MS);
    },
    stop() {
      clearTimer(timer);
      timer = null;
    },
    // Resolves to the release or null (up to date); rejects when GitHub cannot be asked.
    async checkNow() {
      const release = await newerRelease(fetchFn, dev ? '0.0.0' : currentVersion);
      if (release) offered.add(release.version);
      return release;
    },
  };
}
