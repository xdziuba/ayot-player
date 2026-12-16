// On-box check of the phone login server, from this computer in the same network. Needs the app on its login screen.
// Sends no real login: only malformed data and random bytes, which the TV must refuse as 'stale'.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectPage } from './lib/cdp.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const ADB = `${ROOT}.tools/platform-tools/adb`;
const BOX = process.env.BOX;
if (!BOX) { console.error('Ustaw BOX=<ip>:5555 (adres boxa z Android TV).'); process.exit(2); }
const PKG = 'io.github.xdziuba.tvplayer';
const PORT = 9335;

const adb = (...args) => execFileSync(ADB, ['-s', BOX, ...args], { maxBuffer: 64 << 20 });
const check = (ok, msg) => { if (!ok) throw new Error(`FAIL: ${msg}`); console.log(`✓ ${msg}`); };
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

execFileSync(ADB, ['connect', BOX]);
if (!adb('shell', 'dumpsys', 'power').toString().includes('mWakefulness=Awake')) {
  console.error('Box is asleep: ask the user to turn the TV on, then rerun.');
  process.exit(2);
}
const pid = adb('shell', 'pidof', PKG).toString().trim();
if (!pid) { console.error('The app is not running: start it and leave it on its login screen.'); process.exit(2); }
execFileSync(ADB, ['-s', BOX, 'forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`]);
const page = await connectPage(PORT);
try {
  const link = await page.evaluate('__tv.phoneLink()');
  check(Boolean(link && link.host && link.port && link.session), 'the phone login server listens (app on its login screen)');
  check(!Object.keys(link).includes('key'), 'the debug hook does not expose the key');
  const base = `http://${link.host}:${link.port}/s/${link.session}/`;
  const res = await fetch(base);
  check(res.status === 200 && (res.headers.get('content-security-policy') || '').includes("default-src 'none'"), 'the phone page is served with a CSP');
  check((await res.text()).includes('Zaloguj telewizor'), 'the phone page has the form');
  for (const name of ['phone.js', 'phone.css', 'phonelink.js', 'nacl.js']) {
    check((await fetch(base + name)).status === 200, `${name} is served`);
  }
  check((await fetch(`${base}provider.json`)).status === 404, 'provider.json is not served');
  check((await fetch(`http://${link.host}:${link.port}/`)).status === 404, 'nothing is served outside the session');
  check((await fetch(`${base}login`, { method: 'POST', body: 'not-a-login' })).status === 400, 'a malformed submission is refused');
  const body = `${b64url(randomBytes(24))}.${b64url(randomBytes(272))}`;
  const post = await fetch(`${base}login`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
  check(post.status === 202, 'a well-formed submission is passed to the TV');
  let state = 'pending';
  for (let i = 0; i < 20 && state === 'pending'; i += 1) {
    await sleep(250);
    state = (await (await fetch(`${base}status`)).json()).state;
  }
  check(state === 'stale', 'the TV refuses bytes not sealed with its key (stale)');
} finally {
  page.close();
}
