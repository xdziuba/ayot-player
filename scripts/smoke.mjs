// On-box smoke test: start the app, check playback, drive the remote and take screenshots.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { connectPage } from './lib/cdp.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const ADB = `${ROOT}.tools/platform-tools/adb`;
const BOX = process.env.BOX;
if (!BOX) { console.error('Ustaw BOX=<ip>:5555 (adres boxa z Android TV).'); process.exit(2); }
const PKG = 'io.github.xdziuba.tvplayer';
const OUT = `${ROOT}build/smoke/`;
const PORT = 9334;

const adb = (...args) => execFileSync(ADB, ['-s', BOX, ...args], { maxBuffer: 64 << 20 });
const key = (code) => adb('shell', 'input', 'keyevent', code);
const shot = (name) => writeFileSync(`${OUT}${name}.png`, adb('exec-out', 'screencap', '-p'));
const check = (ok, msg) => { if (!ok) throw new Error(`FAIL: ${msg}`); console.log(`✓ ${msg}`); };
const longOk = () => adb('shell', 'input', 'keyevent', '--longpress', 'KEYCODE_DPAD_CENTER');
const presses = (code, n) => { for (let i = 0; i < n; i++) key(code); };
const js = (value) => JSON.stringify(value);
const NEXT_QUALITY = { auto: 'max', max: 'saver', saver: 'auto' };

mkdirSync(OUT, { recursive: true });
execFileSync(ADB, ['connect', BOX]);
if (!adb('shell', 'dumpsys', 'power').toString().includes('mWakefulness=Awake')) {
  console.error('Box is asleep: ask the user to turn the TV on, then rerun.');
  process.exit(2);
}
adb('shell', 'am', 'force-stop', PKG);
adb('shell', 'am', 'start', '-n', `${PKG}/.MainActivity`);
await sleep(4000);
const pid = adb('shell', 'pidof', PKG).toString().trim();
execFileSync(ADB, ['-s', BOX, 'forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`]);
const page = await connectPage(PORT);
const get = (expr) => page.evaluate(expr);
async function waitFor(desc, expr, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await get(expr)) return;
    await sleep(500);
  }
  throw new Error(`Timeout waiting for: ${desc}`);
}
// readyState alone passes on the first frame, which may stay frozen for seconds: wait for the clock to move.
async function waitForPlayback(desc, readyMs) {
  await waitFor(desc, '__tv.video.readyState >= 3', readyMs);
  const t0 = Number(await get('__tv.video.currentTime'));
  await waitFor(`${desc}: currentTime advances past ${t0}`, `__tv.video.currentTime > ${t0}`, 15000);
}

// After a zap the new channel either plays or shows the app's refusal status (e.g. a channel limited to the operator's network).
async function waitForPlaybackOrRefusal(desc, readyMs) {
  const refused = "!document.getElementById('status').hidden";
  await waitFor(desc, `__tv.video.readyState >= 3 || ${refused}`, readyMs);
  if (await get(refused)) {
    console.log(`  (channel refused, the app shows: ${await get("document.getElementById('status').textContent")})`);
    return;
  }
  await waitForPlayback(desc, readyMs);
}

// Takes a favourite the smoke added off the account again: hold OK on it in the channel list.
// Never presses OK on another channel: it waits for the list cursor to sit on `id` first. True once the account agrees.
async function removeFavorite(id) {
  if (!(await get('__tv.refreshFavorites()')).includes(id)) return true;
  for (let i = 0; i < 4 && (await get('__tv.state.overlay')) !== null; i++) {
    key('KEYCODE_BACK');
    await sleep(700);
  }
  key('KEYCODE_DPAD_CENTER');
  await waitFor('channel list on the favourite', `__tv.state.overlay === "channels" && __tv.state.cursorId === ${js(id)}`, 3000);
  longOk();
  await waitFor('favourite removed', `!__tv.state.favorites.includes(${js(id)})`, 4000);
  await get('__tv.favoritesSettled()');
  if (await get(`__tv.state.favorites.includes(${js(id)})`)) throw new Error('FAIL: the app reverted the removal (the server refused it or its answer was not understood)');
  key('KEYCODE_BACK');
  await waitFor('panel closed', '__tv.state.overlay === null', 3000);
  return !(await get('__tv.refreshFavorites()')).includes(id);
}

try {
  if ((await get('__tv.state.screen')) === 'login') {
    shot('00-login');
    console.log('The app shows the login screen: ask the user to log in with the remote, then rerun.');
    process.exit(3);
  }
  await waitFor('channel list', '__tv.channelCount > 0');
  await waitForPlayback('playback', 45000);
  check(true, 'video is playing (currentTime advances)');
  shot('01-watch');

  const before = await get('__tv.state.currentId');
  key('KEYCODE_DPAD_UP');
  await sleep(1500);
  check((await get('__tv.state.currentId')) !== before, 'Up switches the channel');
  await waitForPlaybackOrRefusal('playback after zap', 20000);
  shot('02-zap');

  key('KEYCODE_DPAD_CENTER');
  await sleep(800);
  check((await get('__tv.state.overlay')) === 'channels', 'OK opens the channel panel');
  shot('03-panel');

  key('KEYCODE_DPAD_DOWN');
  await sleep(400);
  key('KEYCODE_DPAD_RIGHT');
  await waitFor('day schedule', '__tv.state.overlay === "schedule" && __tv.state.scheduleLength > 0', 20000);
  check(true, 'Right shows the day schedule');
  shot('04-schedule');

  key('KEYCODE_BACK');
  await sleep(500);
  check((await get('__tv.state.overlay')) === 'channels', 'Back returns to the channel list');
  key('KEYCODE_BACK');
  await sleep(500);
  check((await get('__tv.state.overlay')) === null, 'Back closes the panel');

  key('KEYCODE_DPAD_LEFT');
  await sleep(500);
  check((await get('__tv.state.banner && __tv.state.details')) === true, 'Left shows programme details');
  shot('05-info');

  // --- Stage 1: channel numbers, previous channel, extra keys ---
  const startId = await get('__tv.state.currentId');
  const target = await get(`(() => {
    const s = __tv.state;
    const shown = s.catalog.filter((c) => !(s.hideHomeOnly && c.homeOnly) && c.id !== ${js(startId)});
    return shown.find((c) => c.lcn === 1) || shown[0] || null;
  })()`);
  for (const d of String(target.lcn)) key(`KEYCODE_${d}`);
  await waitFor('the typed number switches', `__tv.state.currentId === ${js(target.id)} && !__tv.state.digits`, 8000);
  check(true, `digits ${target.lcn} switch to that channel`);
  await waitForPlaybackOrRefusal('playback after digits', 20000);

  key('KEYCODE_LAST_CHANNEL');
  await waitFor('previous channel', `__tv.state.currentId === ${js(startId)}`, 5000);
  check(true, 'LAST_CHANNEL goes back to the previous channel');
  key('KEYCODE_LAST_CHANNEL');
  await waitFor('previous channel again', `__tv.state.currentId === ${js(target.id)}`, 5000);
  check(true, 'LAST_CHANNEL again swaps them back');
  await waitForPlaybackOrRefusal('playback after the swap', 20000);

  key('KEYCODE_MENU');
  await waitFor('Menu opens the options', '__tv.state.overlay === "options"', 3000);
  check(true, 'Menu (tv.onKey) opens the options window');
  key('KEYCODE_BACK');
  await waitFor('options closed', '__tv.state.overlay === null', 3000);

  longOk();
  await waitFor('held OK opens the options', '__tv.state.overlay === "options"', 4000);
  check(true, 'holding OK opens the options window (okLong from the auto-repeat)');
  shot('06-options');

  // Audio: only on a channel with two tracks or more.
  await waitFor('audio tracks known', '__tv.state.audio.langs.length > 0', 10000).catch(() => {});
  const audio = await get('__tv.audio()');
  if (audio.langs.length >= 2) {
    presses('KEYCODE_DPAD_DOWN', (await get('__tv.optionRows()')).indexOf('audio'));
    key('KEYCODE_DPAD_RIGHT');
    await waitFor('audio switched', `__tv.audio().current !== ${js(audio.current)}`, 5000);
    check(true, `Right on Dźwięk switches the audio (${audio.current} → ${await get('__tv.audio().current')})`);
    key('KEYCODE_DPAD_LEFT');
    await waitFor('audio back', `__tv.audio().current === ${js(audio.current)}`, 5000);
    check(true, 'Left switches it back');
  } else {
    console.log('  (one audio track on this channel: audio check skipped)');
  }
  key('KEYCODE_BACK');
  await waitFor('options closed', '__tv.state.overlay === null', 3000);

  // Favourite: add from the options window, remove by holding OK in the list; the account ends as it began.
  // Only with Wszystkie in effect: then the list opens with its cursor on the playing channel.
  const favId = await get('__tv.state.currentId');
  if ((await get('__tv.state.activeFilter')) !== 'all') {
    console.log('  (a filter other than Wszystkie is in effect: favourite check skipped, the account is not touched)');
  } else if ((await get('__tv.refreshFavorites()')).includes(favId)) {
    console.log('  (the playing channel already is a favourite: favourite check skipped, the account is not touched)');
  } else {
    let added = false;
    try {
      longOk();
      await waitFor('options', '__tv.state.overlay === "options"', 4000);
      presses('KEYCODE_DPAD_DOWN', (await get('__tv.optionRows()')).indexOf('favorite'));
      added = true;
      key('KEYCODE_DPAD_CENTER');
      await waitFor('favourite shown', `__tv.state.favorites.includes(${js(favId)})`, 3000);
      await get('__tv.favoritesSettled()');
      check(await get(`__tv.state.favorites.includes(${js(favId)})`), 'the app keeps the ★ once the server answered (no revert)');
      check((await get('__tv.refreshFavorites()')).includes(favId), 'Dodaj do ulubionych saves the favourite on the account');
      key('KEYCODE_DPAD_CENTER');
      await waitFor('channel list', '__tv.state.overlay === "channels"', 3000);
      shot('07-favorite');
      key('KEYCODE_BACK');
      await waitFor('panel closed', '__tv.state.overlay === null', 3000);
      check(await removeFavorite(favId), 'holding OK in the list removes it again');
      added = false;
    } finally {
      if (added && !(await removeFavorite(favId).catch(() => false))) {
        console.error(`!! Channel ${favId} may still be a favourite: hold OK on it in the list to remove it.`);
      }
    }
  }

  // Rail and settings, only when the saved filter is Wszystkie (the checks leave it so).
  if ((await get('__tv.state.filter')) === 'all') {
    key('KEYCODE_DPAD_CENTER');
    await waitFor('channel list', '__tv.state.overlay === "channels"', 3000);
    key('KEYCODE_DPAD_LEFT');
    await waitFor('rail', '__tv.state.overlay === "rail"', 3000);
    key('KEYCODE_DPAD_DOWN');
    await waitFor('preview of Ulubione', '__tv.state.filter === "fav"', 3000);
    check(true, 'Down on the rail previews Ulubione');
    shot('08-rail');
    key('KEYCODE_DPAD_UP');
    await waitFor('back on Wszystkie', '__tv.state.filter === "all"', 3000);
    presses('KEYCODE_DPAD_DOWN', (await get('__tv.railKeys()')).length - 1);
    key('KEYCODE_DPAD_CENTER');
    await waitFor('settings', '__tv.state.overlay === "settings"', 3000);
    check((await get('__tv.state.filter')) === 'all', 'OK on Ustawienia opens the settings, the filter stays');
    shot('09-settings');

    const rows = await get('__tv.settingRows()');
    const q0 = await get('__tv.state.quality');
    const q1 = NEXT_QUALITY[q0];
    check(Boolean(q1), `the saved picture quality is a known one (${q0})`);
    presses('KEYCODE_DPAD_DOWN', rows.indexOf('quality'));
    try {
      key('KEYCODE_DPAD_RIGHT');
      await waitFor('next quality', `__tv.state.quality === ${js(q1)}`, 3000);
      check((await get('JSON.parse(localStorage.getItem("tv:prefs")).quality')) === q1, 'a new picture quality is saved');
    } finally {
      // Back to the quality the box had, whatever failed above (Left steps back one value on the quality row).
      if ((await get('__tv.state.quality')) !== q0 && (await get('__tv.state.overlay')) === 'settings') key('KEYCODE_DPAD_LEFT');
    }
    await waitFor('quality back', `__tv.state.quality === ${js(q0)}`, 3000);
    check(true, 'and set back');
    presses('KEYCODE_DPAD_DOWN', rows.indexOf('about') - rows.indexOf('quality'));
    key('KEYCODE_DPAD_CENTER');
    await waitFor('Informacje', '__tv.state.overlay === "about" && !document.getElementById("menu").textContent.includes("Ładowanie")', 8000);
    // Compared inside the page: no secret ever leaves it.
    const clean = await get(`(() => {
      const text = document.getElementById('menu').textContent;
      return ['device_id', 'dottv: sessionToken', 'dottv: refreshToken', 'tv:profileId']
        .map((k) => localStorage.getItem(k)).every((v) => !v || v.length < 6 || !text.includes(v));
    })()`);
    check(clean, 'Informacje shows no token, device id or profile id');
    check(await get('document.getElementById("menu").textContent.includes("Widevine")'), 'Informacje shows the Widevine level');
    shot('10-about');
    key('KEYCODE_BACK');
    await waitFor('settings again', '__tv.state.overlay === "settings"', 3000);
    key('KEYCODE_BACK');
    await waitFor('rail again', '__tv.state.overlay === "rail"', 3000);
    key('KEYCODE_BACK');
    await waitFor('panel closed', '__tv.state.overlay === null', 3000);
    check((await get('__tv.state.filter')) === 'all', 'Back from the settings leaves the filter as it was');
  } else {
    console.log('  (a filter other than Wszystkie is saved: rail and settings checks skipped)');
  }
  console.log(`Smoke OK. Tracks: ${JSON.stringify(await get('__tv.tracks()'))}. Screenshots in ${OUT}`);
} finally {
  page.close();
}
