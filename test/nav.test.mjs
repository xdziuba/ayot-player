import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialState, reduce, keyFromEvent, ZAP_DELAY_MS, DIGITS_MS, BANNER_MS, PANEL_IDLE_MS, EXIT_WINDOW_MS, EXIT_HINT,
} from '../web/js/nav.js';
import { optionsRows, settingsRows } from '../web/js/nav/menus.js';
import { radioList } from '../web/js/nav/radio.js';

function run(state, ...events) {
  let s = state;
  const effects = [];
  for (const e of events) {
    const r = reduce(s, e);
    s = r.state;
    effects.push(...r.effects);
  }
  return { state: s, effects };
}
const key = (k) => ({ type: 'key', key: k });
const fire = (name) => ({ type: 'timer', name });
const chans = (...ids) => ({ type: 'channels', channels: ids.map((id) => ({ id })) });
const plays = (effects) => effects.filter((e) => e.type === 'play').map((e) => e.id);
const hasTimer = (effects, name, ms) => effects.some((e) => e.type === 'timer' && e.name === name && e.ms === ms);
const watching = (current = 'b') =>
  run(initialState(), { type: 'loggedIn' }, chans('a', 'b', 'c'), { type: 'start', id: current }).state;

test('keyFromEvent maps remote keys and ignores others', () => {
  assert.equal(keyFromEvent({ key: 'ArrowUp' }), 'up');
  assert.equal(keyFromEvent({ key: 'ArrowDown' }), 'down');
  assert.equal(keyFromEvent({ key: 'ArrowLeft' }), 'left');
  assert.equal(keyFromEvent({ key: 'ArrowRight' }), 'right');
  assert.equal(keyFromEvent({ key: 'Enter' }), 'ok');
  assert.equal(keyFromEvent({ key: 'Escape' }), 'back');
  assert.equal(keyFromEvent({ key: 'a' }), null);
});

test('start plays the channel and shows the banner', () => {
  const r = run(initialState(), { type: 'loggedIn' }, chans('a', 'b'), { type: 'start', id: 'b' });
  assert.deepEqual(plays(r.effects), ['b']);
  assert.equal(r.state.currentId, 'b');
  assert.equal(r.state.banner, true);
  assert.ok(hasTimer(r.effects, 'banner', BANNER_MS));
});

test('up shows the next channel at once but loads it only after the zap delay', () => {
  const r1 = run(watching('b'), key('up'));
  assert.equal(r1.state.pendingId, 'c');
  assert.deepEqual(plays(r1.effects), []);
  assert.ok(hasTimer(r1.effects, 'zap', ZAP_DELAY_MS));
  const r2 = run(r1.state, fire('zap'));
  assert.deepEqual(plays(r2.effects), ['c']);
  assert.equal(r2.state.currentId, 'c');
  assert.equal(r2.state.pendingId, null);
});

test('repeated presses skip channels with a single load and wrap around', () => {
  assert.deepEqual(plays(run(watching('b'), key('up'), key('up'), fire('zap')).effects), ['a']);
  assert.deepEqual(plays(run(watching('a'), key('down'), fire('zap')).effects), ['c']);
});

test('zapping back to the current channel does not reload it', () => {
  const r = run(watching('b'), key('up'), key('down'), fire('zap'));
  assert.deepEqual(plays(r.effects), []);
  assert.equal(r.state.currentId, 'b');
});

test('banner hides after its timeout but stays while a zap is pending', () => {
  assert.equal(run(watching('b'), fire('banner')).state.banner, false);
  assert.equal(run(watching('b'), key('up'), fire('banner')).state.banner, true);
});

test('left and right show the banner with programme details', () => {
  const r = run(watching('b'), fire('banner'), key('right'));
  assert.equal(r.state.banner, true);
  assert.equal(r.state.details, true);
  assert.equal(run(r.state, key('up')).state.details, false);
});

test('ok opens the channel panel on the playing channel, committing a pending zap first', () => {
  const r = run(watching('b'), key('up'), key('ok'));
  assert.deepEqual(plays(r.effects), ['c']);
  assert.equal(r.state.overlay, 'channels');
  assert.equal(r.state.cursorId, 'c');
  assert.equal(r.state.banner, false);
  assert.ok(hasTimer(r.effects, 'panel', PANEL_IDLE_MS));
});

test('in the panel arrows move the cursor without playing and ok switches channel', () => {
  const opened = run(watching('a'), key('ok')).state;
  const moved = run(opened, key('down'), key('down'));
  assert.equal(moved.state.cursorId, 'c');
  assert.deepEqual(plays(moved.effects), []);
  const chosen = run(moved.state, key('ok'));
  assert.deepEqual(plays(chosen.effects), ['c']);
  assert.equal(chosen.state.overlay, null);
  assert.equal(chosen.state.currentId, 'c');
  assert.equal(chosen.state.banner, true);
});

test('up in the panel moves to the previous channel', () => {
  assert.equal(run(watching('b'), key('ok'), key('up')).state.cursorId, 'a');
});

test('ok on the channel already playing just closes the panel', () => {
  const r = run(watching('a'), key('ok'), key('ok'));
  assert.deepEqual(plays(r.effects), []);
  assert.equal(r.state.overlay, null);
});

test('right opens the day schedule for the highlighted channel', () => {
  const r = run(watching('a'), key('ok'), key('down'), key('right'));
  assert.equal(r.state.overlay, 'schedule');
  assert.deepEqual(r.effects.filter((e) => e.type === 'loadSchedule'), [{ type: 'loadSchedule', id: 'b' }]);
  const ready = run(r.state, { type: 'scheduleReady', length: 5, nowIndex: 2 });
  assert.equal(ready.state.scheduleIndex, 2);
  assert.equal(run(ready.state, key('down'), key('down'), key('down')).state.scheduleIndex, 4);
  assert.equal(run(ready.state, key('up'), key('up'), key('up')).state.scheduleIndex, 0);
});

test('ok in the schedule switches to that channel and closes everything', () => {
  const r = run(watching('a'), key('ok'), key('down'), key('right'),
    { type: 'scheduleReady', length: 3, nowIndex: 0 }, key('ok'));
  assert.deepEqual(plays(r.effects), ['b']);
  assert.equal(r.state.overlay, null);
});

test('back and left step out of the schedule, then the panel, without arming exit', () => {
  const inSchedule = run(watching('a'), key('ok'), key('right')).state;
  const toPanel = run(inSchedule, key('back'));
  assert.equal(toPanel.state.overlay, 'channels');
  const closed = run(toPanel.state, key('back'));
  assert.equal(closed.state.overlay, null);
  assert.equal(closed.state.exitArmed, false);
  assert.equal(run(inSchedule, key('left')).state.overlay, 'channels');
  assert.equal(run(toPanel.state, key('left')).state.overlay, 'rail');
});

test('the panel closes itself after the idle timeout', () => {
  assert.equal(run(watching('a'), key('ok'), fire('panel')).state.overlay, null);
});

test('back twice exits; a single back only shows the hint until the window passes', () => {
  const once = run(watching('a'), key('back'));
  assert.equal(once.state.exitArmed, true);
  assert.ok(once.effects.some((e) => e.type === 'toast' && e.text === EXIT_HINT && e.ms === EXIT_WINDOW_MS));
  assert.ok(hasTimer(once.effects, 'exit', EXIT_WINDOW_MS));
  assert.ok(run(once.state, key('back')).effects.some((e) => e.type === 'exit'));
  assert.ok(!run(once.state, fire('exit'), key('back')).effects.some((e) => e.type === 'exit'));
});

test('another key between two backs cancels the exit', () => {
  const r = run(watching('a'), key('back'), key('left'), key('back'));
  assert.ok(!r.effects.some((e) => e.type === 'exit'));
});

test('on the login screen only back is handled', () => {
  const s = run(initialState(), chans('a')).state;
  const r = run(s, key('up'), key('ok'));
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.pendingId, null);
  assert.ok(run(s, key('back'), key('back')).effects.some((e) => e.type === 'exit'));
});

test('logout returns to the login screen, closes overlays and forgets the playing channel', () => {
  const r = run(watching('a'), key('ok'), { type: 'logout' });
  assert.equal(r.state.screen, 'login');
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.currentId, null);
});

test('a zap timer that fires after OK already committed the zap changes nothing', () => {
  const opened = run(watching('b'), key('up'), key('ok'));
  const late = run(opened.state, fire('zap'));
  assert.deepEqual(late.effects, []);
  assert.equal(late.state.banner, false);
  assert.equal(late.state.overlay, 'channels');
});

test('the channels event builds the catalog and the list in number order', () => {
  const s = run(initialState(), { type: 'channels', channels: [{ id: 1, lcn: 3 }, { id: 2, lcn: 7, homeOnly: true }] }).state;
  assert.deepEqual(s.catalog, [
    { id: '1', lcn: 3, homeOnly: false, categories: [] },
    { id: '2', lcn: 7, homeOnly: true, categories: [] },
  ]);
  assert.deepEqual(s.channelIds, ['1', '2']);
  assert.equal(s.activeFilter, 'all');
});

test('the favourites filter from prefs limits the list and zapping', () => {
  const s = run(watching('a'), { type: 'prefs', prefs: { filter: 'fav' } }, { type: 'favorites', ids: ['a', 'c'] }).state;
  assert.deepEqual(s.channelIds, ['a', 'c']);
  assert.equal(s.activeFilter, 'fav');
  assert.equal(run(s, key('up'), fire('zap')).state.currentId, 'c');
});

test('an empty filter works as all until it has channels again', () => {
  const s = run(watching('a'), { type: 'prefs', prefs: { filter: 'fav' } }).state;
  assert.equal(s.filter, 'fav');
  assert.equal(s.activeFilter, 'all');
  assert.deepEqual(s.channelIds, ['a', 'b', 'c']);
  assert.deepEqual(run(s, { type: 'favorites', ids: ['b'] }).state.channelIds, ['b']);
});

test('zapping from a channel outside the filter goes to the nearest listed one by number', () => {
  const s = run(watching('b'), { type: 'prefs', prefs: { filter: 'fav' } }, { type: 'favorites', ids: ['a', 'c'] }).state;
  assert.equal(run(s, key('up'), fire('zap')).state.currentId, 'c');
  assert.equal(run(s, key('down'), fire('zap')).state.currentId, 'a');
});

test('hiding channels limited to the operator network removes them from the list', () => {
  const s = run(initialState(), { type: 'loggedIn' },
    { type: 'channels', channels: [{ id: 'a' }, { id: 'b', homeOnly: true }, { id: 'c' }] },
    { type: 'prefs', prefs: { hideHomeOnly: true } }).state;
  assert.deepEqual(s.channelIds, ['a', 'c']);
});

test('the panel opens on the nearest listed channel when the playing one is filtered out', () => {
  const s = run(watching('b'), { type: 'prefs', prefs: { filter: 'fav' } }, { type: 'favorites', ids: ['a', 'c'] }, key('ok')).state;
  assert.equal(s.overlay, 'channels');
  assert.equal(s.cursorId, 'c');
});

test('prefs set quality and start channel', () => {
  const s = run(initialState(), { type: 'prefs', prefs: { quality: 'max', startChannel: '173' } }).state;
  assert.equal(s.quality, 'max');
  assert.equal(s.startChannel, '173');
});

test('keyFromEvent passes digits through', () => {
  assert.equal(keyFromEvent({ key: '0' }), '0');
  assert.equal(keyFromEvent({ key: '7' }), '7');
});

const numbered = () => run(initialState(), { type: 'loggedIn' },
  { type: 'channels', channels: [{ id: 'a', lcn: 1 }, { id: 'b', lcn: 2 }, { id: 'k', lcn: 420 }, { id: 'h', lcn: 42, homeOnly: true }] },
  { type: 'start', id: 'a' }).state;

test('digits build a number and switch to that channel after the pause', () => {
  const typing = run(numbered(), key('4'), key('2'), key('0'));
  assert.equal(typing.state.digits, '420');
  assert.ok(hasTimer(typing.effects, 'digits', DIGITS_MS));
  assert.deepEqual(plays(typing.effects), []);
  const done = run(typing.state, fire('digits'));
  assert.deepEqual(plays(done.effects), ['k']);
  assert.equal(done.state.digits, '');
  assert.equal(done.state.currentId, 'k');
});

test('OK switches at once; Back clears the number without arming exit', () => {
  assert.deepEqual(plays(run(numbered(), key('2'), key('ok')).effects), ['b']);
  const cleared = run(numbered(), key('2'), key('back'));
  assert.equal(cleared.state.digits, '');
  assert.equal(cleared.state.exitArmed, false);
  assert.deepEqual(plays(run(cleared.state, fire('digits')).effects), []);
});

test('an unknown or hidden number shows a toast', () => {
  const r = run(numbered(), key('9'), key('9'), fire('digits'));
  assert.ok(r.effects.some((e) => e.type === 'toast' && e.text === 'Brak kanału 99'));
  const hidden = run(numbered(), { type: 'prefs', prefs: { hideHomeOnly: true } }, key('4'), key('2'), fire('digits'));
  assert.ok(hidden.effects.some((e) => e.type === 'toast' && e.text === 'Brak kanału 42'));
});

test('at most four digits; another key cancels the number and acts', () => {
  assert.equal(run(numbered(), key('1'), key('2'), key('3'), key('4'), key('5')).state.digits, '1234');
  const r = run(numbered(), key('2'), key('up'));
  assert.equal(r.state.digits, '');
  assert.equal(r.state.pendingId, 'b');
});

test('digits are ignored while an overlay is open', () => {
  assert.equal(run(numbered(), key('ok'), key('4')).state.digits, '');
});

test('the previous channel is the one before the last change; last swaps them', () => {
  const r = run(watching('a'), key('up'), fire('zap'));
  assert.equal(r.state.previousId, 'a');
  const back = run(r.state, key('last'));
  assert.deepEqual(plays(back.effects), ['a']);
  assert.equal(back.state.previousId, 'b');
  assert.deepEqual(plays(run(watching('a'), key('last')).effects), []);
});

test('switching from the panel also remembers the previous channel', () => {
  assert.equal(run(watching('a'), key('ok'), key('down'), key('ok')).state.previousId, 'a');
});

test('info shows details, guide opens the programme grid, the audio key asks for the next track', () => {
  assert.equal(run(watching('a'), fire('banner'), key('info')).state.details, true);
  assert.equal(run(watching('a'), key('guide')).state.overlay, 'grid');
  assert.ok(run(watching('a'), key('guide')).effects.some((e) => e.type === 'openGrid'));
  assert.deepEqual(run(watching('a'), key('audio')).effects.filter((e) => e.type === 'cycleAudio'), [{ type: 'cycleAudio', dir: 1 }]);
});

// Rail of categorized(): Wszystkie, Ulubione, Informacje, Sport, Ustawienia.
const categorized = () => run(initialState(), { type: 'loggedIn' },
  { type: 'channels', channels: [
    { id: 'a', lcn: 1, categories: [{ id: '2', name: 'Informacje', pos: 2 }] },
    { id: 'b', lcn: 2, categories: [{ id: '13', name: 'Sport', pos: 7 }] },
    { id: 'c', lcn: 3, categories: [{ id: '13', name: 'Sport', pos: 7 }] },
  ] },
  { type: 'favorites', ids: ['c'] },
  { type: 'start', id: 'a' }).state;

test('left in the channel list opens the rail on the filter in effect', () => {
  const r = run(categorized(), key('ok'), key('left'));
  assert.equal(r.state.overlay, 'rail');
  assert.equal(r.state.railIndex, 2, 'on Wszystkie, below Przewodnik and Radio');
});

test('moving on the rail previews the filter without saving it', () => {
  const r = run(categorized(), key('ok'), key('left'), key('down'));
  assert.equal(r.state.filter, 'fav');
  assert.deepEqual(r.state.channelIds, ['c']);
  assert.ok(!r.effects.some((e) => e.type === 'savePrefs'));
  assert.deepEqual(run(r.state, key('down'), key('down')).state.channelIds, ['b', 'c']);
});

test('right or OK on a filter commits it, saves it and returns to the list', () => {
  const r = run(categorized(), key('ok'), key('left'), key('down'), key('right'));
  assert.equal(r.state.overlay, 'channels');
  assert.equal(r.state.filter, 'fav');
  assert.equal(r.state.cursorId, 'c');
  assert.ok(r.effects.some((e) => e.type === 'savePrefs'));
  assert.equal(run(r.state, key('back'), key('up'), fire('zap')).state.currentId, 'c');
  assert.equal(run(categorized(), key('ok'), key('left'), key('down'), key('ok')).state.overlay, 'channels');
});

test('back on the rail closes the panel and keeps the filter that was in effect', () => {
  const r = run(categorized(), key('ok'), key('left'), key('down'), key('down'), key('back'));
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.filter, 'all');
  assert.deepEqual(r.state.channelIds, ['a', 'b', 'c']);
  assert.ok(!r.effects.some((e) => e.type === 'savePrefs'));
});

test('an empty filter cannot be chosen: the rail stays open', () => {
  const s = run(categorized(), { type: 'favorites', ids: [] }, key('ok'), key('left'), key('down')).state;
  assert.deepEqual(s.channelIds, []);
  assert.equal(run(s, key('right')).state.overlay, 'rail');
  assert.equal(run(s, key('ok')).state.overlay, 'rail');
});

test('OK on Ustawienia opens the settings with the filter from before the rail', () => {
  const r = run(categorized(), key('ok'), key('left'), key('down'), key('down'), key('down'), key('down'), key('down'), key('ok'));
  assert.equal(r.state.overlay, 'settings');
  assert.equal(r.state.menuIndex, 0);
  assert.equal(r.state.filter, 'all');
});

test('the rail closes after the idle timeout without changing the filter', () => {
  const r = run(categorized(), key('ok'), key('left'), key('down'), fire('panel'));
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.filter, 'all');
});

test('holding OK on the list asks to toggle the highlighted channel as a favourite', () => {
  const r = run(categorized(), key('ok'), key('down'), key('okLong'));
  assert.deepEqual(r.effects.filter((e) => e.type === 'toggleFavorite'), [{ type: 'toggleFavorite', id: 'b' }]);
  assert.equal(r.state.overlay, 'channels');
});

test('removing the highlighted favourite in the favourites list moves the cursor on', () => {
  const s = run(categorized(), { type: 'favorites', ids: ['b', 'c'] }, key('ok'), key('left'), key('down'), key('right')).state;
  assert.deepEqual(s.channelIds, ['b', 'c']);
  assert.equal(s.cursorId, 'b');
  assert.equal(run(s, { type: 'favorites', ids: ['c'] }).state.cursorId, 'c');
});

test('beside Ustawienia the list is the one in effect, even when the committed filter has emptied', () => {
  const committed = run(categorized(), key('ok'), key('left'), key('down'), key('right'), { type: 'favorites', ids: [] }).state;
  assert.equal(committed.filter, 'fav');
  const r = run(committed, key('left'), key('down'), key('down'), key('down'), key('down'));
  assert.equal(r.state.overlay, 'rail');
  assert.deepEqual(r.state.channelIds, ['a', 'b', 'c']);
  assert.equal(r.state.activeFilter, 'all');
  assert.equal(run(r.state, key('back')).state.filter, 'fav');
});

test('right or OK on the filter that is already committed saves nothing', () => {
  const r = run(categorized(), key('ok'), key('left'), key('right'));
  assert.equal(r.state.overlay, 'channels');
  assert.ok(!r.effects.some((e) => e.type === 'savePrefs'));
  assert.ok(!run(categorized(), key('ok'), key('left'), key('ok')).effects.some((e) => e.type === 'savePrefs'));
});

test('holding OK with no highlighted channel does nothing', () => {
  const s = { ...run(categorized(), key('ok')).state, cursorId: null };
  assert.deepEqual(run(s, key('okLong')).effects.filter((e) => e.type === 'toggleFavorite'), []);
});

test('the rail opens on the committed filter when it is not Wszystkie', () => {
  const committed = run(categorized(), key('ok'), key('left'), key('down'), key('down'), key('down'), key('right')).state;
  assert.equal(committed.filter, 'cat:13');
  assert.equal(run(committed, key('left')).state.railIndex, 5);
});

// full(): two profiles (Jan, Dzieci), playing b after a zap from a (previous a), b has two audio tracks.
const full = () => run(initialState(), { type: 'loggedIn' },
  { type: 'channels', channels: [{ id: 'a', lcn: 1 }, { id: 'b', lcn: 2 }, { id: 'c', lcn: 3 }] },
  { type: 'profiles', profiles: [{ id: '5', name: 'Jan', isKid: false }, { id: '7', name: 'Dzieci', isKid: true }], currentId: '5' },
  { type: 'start', id: 'a' }, key('up'), fire('zap'),
  { type: 'audioTracks', langs: ['pl', 'en'], current: 'pl' }).state;
// Rail without categories: Wszystkie, Ulubione, Ustawienia.
const openSettings = (s) => run(s, key('ok'), key('left'), key('down'), key('down'), key('down'), key('ok')).state;

test('holding OK or Menu opens the options window with an idle timeout', () => {
  for (const k of ['okLong', 'menu']) {
    const r = run(full(), key(k));
    assert.equal(r.state.overlay, 'options');
    assert.equal(r.state.menuIndex, 0);
    assert.ok(hasTimer(r.effects, 'panel', PANEL_IDLE_MS));
  }
});

test('options rows: previous channel, audio only with two tracks, favourite', () => {
  assert.deepEqual(optionsRows(full()), ['previous', 'audio', 'favorite', 'sleep', 'startOver']);
  assert.deepEqual(optionsRows(run(full(), { type: 'audioTracks', langs: ['pl'], current: 'pl' }).state), ['previous', 'favorite', 'sleep', 'startOver']);
  const fresh = run(initialState(), { type: 'loggedIn' }, chans('a'), { type: 'start', id: 'a' }).state;
  assert.deepEqual(optionsRows(fresh), ['favorite', 'sleep', 'startOver']);
});

test('options: OK on the previous channel switches back and closes', () => {
  const r = run(full(), key('okLong'), key('ok'));
  assert.deepEqual(plays(r.effects), ['a']);
  assert.equal(r.state.overlay, null);
});

test('options: left/right on Dźwięk ask for the previous/next track and keep the window', () => {
  const r = run(full(), key('okLong'), key('down'), key('right'), key('left'));
  assert.deepEqual(r.effects.filter((e) => e.type === 'cycleAudio'), [{ type: 'cycleAudio', dir: 1 }, { type: 'cycleAudio', dir: -1 }]);
  assert.equal(r.state.overlay, 'options');
});

test('options: OK on the favourite row toggles the playing channel and closes', () => {
  const r = run(full(), key('okLong'), key('down'), key('down'), key('ok'));
  assert.deepEqual(r.effects.filter((e) => e.type === 'toggleFavorite'), [{ type: 'toggleFavorite', id: 'b' }]);
  assert.equal(r.state.overlay, null);
});

test('options close on back and after the idle timeout', () => {
  assert.equal(run(full(), key('okLong'), key('back')).state.overlay, null);
  assert.equal(run(full(), key('okLong'), fire('panel')).state.overlay, null);
});

test('a new channel forgets the audio tracks of the old one', () => {
  assert.deepEqual(run(full(), key('up'), fire('zap')).state.audio, { langs: [], current: '' });
});

test('settings rows depend on profiles and autostart support', () => {
  assert.deepEqual(settingsRows(full()), ['profile', 'quality', 'start', 'homeOnly', 'about', 'updates', 'logout']);
  const one = run(full(), { type: 'profiles', profiles: [{ id: '5', name: 'Jan', isKid: false }], currentId: '5' },
    { type: 'autostart', supported: true, on: false }).state;
  assert.deepEqual(settingsRows(one), ['quality', 'start', 'homeOnly', 'autostart', 'about', 'updates', 'logout']);
});

test('quality cycles with left/right and is saved and applied', () => {
  const s = openSettings(full());
  assert.equal(s.overlay, 'settings');
  const r = run(s, key('down'), key('right'));
  assert.equal(r.state.quality, 'max');
  assert.ok(r.effects.some((e) => e.type === 'savePrefs'));
  assert.ok(r.effects.some((e) => e.type === 'quality'));
  assert.equal(run(r.state, key('right')).state.quality, 'saver');
  assert.equal(run(r.state, key('left'), key('left')).state.quality, 'saver');
});

test('start channel toggles between the last watched and the playing channel', () => {
  const s = run(openSettings(full()), key('down'), key('down')).state;
  const fixed = run(s, key('right'));
  assert.equal(fixed.state.startChannel, 'b');
  assert.ok(fixed.effects.some((e) => e.type === 'savePrefs'));
  assert.equal(run(fixed.state, key('left')).state.startChannel, 'last');
});

test('hiding home-network channels updates the lists and is saved', () => {
  const withHome = run(full(), { type: 'channels', channels: [{ id: 'a', lcn: 1 }, { id: 'b', lcn: 2 }, { id: 'c', lcn: 3, homeOnly: true }] }).state;
  const s = run(openSettings(withHome), key('down'), key('down'), key('down')).state;
  const r = run(s, key('ok'));
  assert.equal(r.state.hideHomeOnly, true);
  assert.deepEqual(r.state.channelIds, ['a', 'b']);
  assert.ok(r.effects.some((e) => e.type === 'savePrefs'));
});

test('profile: OK opens the picker on the current profile; a kid profile cannot switch', () => {
  const r = run(openSettings(full()), key('ok'));
  assert.equal(r.state.overlay, 'profiles');
  assert.equal(r.state.menuIndex, 0);
  const kid = run(full(), { type: 'profiles', profiles: [{ id: '5', name: 'Jan', isKid: false }, { id: '7', name: 'Dzieci', isKid: true }], currentId: '7' }).state;
  assert.equal(run(openSettings(kid), key('ok')).state.overlay, 'settings');
});

test('picker: OK on another profile asks to switch; on the current one or Back returns to the settings', () => {
  const picker = run(openSettings(full()), key('ok')).state;
  assert.deepEqual(run(picker, key('right'), key('ok')).effects.filter((e) => e.type === 'selectProfile'), [{ type: 'selectProfile', id: '7' }]);
  assert.equal(run(picker, key('ok')).state.overlay, 'settings');
  assert.equal(run(picker, key('back')).state.overlay, 'settings');
});

test('a required pick after login: back arms exit instead of closing', () => {
  const s = run(initialState(), { type: 'loggedIn' },
    { type: 'profiles', profiles: [{ id: '5', name: 'Jan' }, { id: '7', name: 'Ola' }], currentId: null, pick: true }).state;
  assert.equal(s.overlay, 'profiles');
  assert.equal(s.mustPickProfile, true);
  const once = run(s, key('back'));
  assert.equal(once.state.overlay, 'profiles');
  assert.equal(once.state.exitArmed, true);
  assert.ok(run(once.state, key('back')).effects.some((e) => e.type === 'exit'));
  assert.deepEqual(run(s, key('down'), key('ok')).effects.filter((e) => e.type === 'selectProfile'), [{ type: 'selectProfile', id: '7' }]);
});

test('the profile event closes the picker and forgets the channels of the old profile', () => {
  const r = run(full(), { type: 'profile', id: '7' });
  assert.equal(r.state.profileId, '7');
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.currentId, null);
  assert.equal(r.state.previousId, null);
  assert.equal(r.state.mustPickProfile, false);
});

test('Informacje loads the about screen; back returns to the settings', () => {
  const s = run(openSettings(full()), key('down'), key('down'), key('down'), key('down')).state;
  const r = run(s, key('ok'));
  assert.equal(r.state.overlay, 'about');
  assert.ok(r.effects.some((e) => e.type === 'loadAbout'));
  assert.equal(run(r.state, key('back')).state.overlay, 'settings');
});

test('Wyloguj asks first: OK logs out, back returns', () => {
  const s = run(openSettings(full()), key('down'), key('down'), key('down'), key('down'), key('down'), key('down'), key('ok')).state;
  assert.equal(s.overlay, 'logout');
  assert.ok(run(s, key('ok')).effects.some((e) => e.type === 'logout'));
  assert.equal(run(s, key('back')).state.overlay, 'settings');
});

test('back in the settings returns to the rail on Ustawienia', () => {
  const r = run(openSettings(full()), key('back'));
  assert.equal(r.state.overlay, 'rail');
  assert.equal(r.state.railIndex, 4);
});

test('autostart toggles and asks the shell to store it', () => {
  const s = run(full(), { type: 'profiles', profiles: [{ id: '5', name: 'Jan' }], currentId: '5' }, { type: 'autostart', supported: true, on: false }).state;
  const r = run(openSettings(s), key('down'), key('down'), key('down'), key('right'));
  assert.equal(r.state.autostart.on, true);
  assert.deepEqual(r.effects.filter((e) => e.type === 'autostart'), [{ type: 'autostart', on: true }]);
});

test('the settings do not close by themselves', () => {
  assert.equal(run(openSettings(full()), fire('panel')).state.overlay, 'settings');
});

test('a slow OK acts as OK in the settings', () => {
  const s = run(openSettings(full()), key('down'), key('down'), key('down'), key('down')).state;
  assert.equal(run(s, key('okLong')).state.overlay, 'about');
});

test('a slow OK in the forced profile picker selects the profile', () => {
  const s = run(initialState(), { type: 'loggedIn' },
    { type: 'profiles', profiles: [{ id: '5', name: 'Jan' }, { id: '7', name: 'Ola' }], currentId: null, pick: true }).state;
  assert.deepEqual(run(s, key('okLong')).effects.filter((e) => e.type === 'selectProfile'), [{ type: 'selectProfile', id: '5' }]);
});

test('a slow OK on the logout question logs out', () => {
  const s = run(openSettings(full()), key('down'), key('down'), key('down'), key('down'), key('down'), key('down'), key('ok')).state;
  assert.ok(run(s, key('okLong')).effects.some((e) => e.type === 'logout'));
});

test('a slow OK while digits are typed commits the number', () => {
  const r = run(full(), key('3'), key('okLong'));
  assert.deepEqual(plays(r.effects), ['c']);
  assert.notEqual(r.state.overlay, 'options');
});

test('a slow OK on the watch screen without digits still opens the options', () => {
  assert.equal(run(full(), key('okLong')).state.overlay, 'options');
});

test('audio tracks arriving keep the options cursor on the same row', () => {
  const one = run(full(), { type: 'audioTracks', langs: ['pl'], current: 'pl' }).state;
  const s = run(one, key('okLong'), key('down')).state;
  assert.equal(s.menuIndex, 1);
  const r = run(s, { type: 'audioTracks', langs: ['pl', 'en'], current: 'pl' });
  assert.equal(r.state.menuIndex, 2);
  assert.deepEqual(run(r.state, key('ok')).effects.filter((e) => e.type === 'toggleFavorite'), [{ type: 'toggleFavorite', id: 'b' }]);
});

test('hiding home-network channels does not stop a playing home-only channel', () => {
  const home = run(full(), { type: 'channels', channels: [{ id: 'a', lcn: 1 }, { id: 'b', lcn: 2, homeOnly: true }, { id: 'c', lcn: 3 }] }).state;
  const s = run(openSettings(home), key('down'), key('down'), key('down')).state;
  const r = run(s, key('ok'));
  assert.equal(r.state.hideHomeOnly, true);
  assert.equal(r.state.currentId, 'b');
  assert.deepEqual(plays(r.effects), []);
  assert.ok(!r.state.channelIds.includes('b'));
});

test('Sprawdź aktualizacje asks main to check', () => {
  const r = run(openSettings(full()), key('down'), key('down'), key('down'), key('down'), key('down'), key('ok'));
  assert.equal(r.state.overlay, 'settings');
  assert.deepEqual(r.effects.filter((e) => e.type === 'checkUpdates'), [{ type: 'checkUpdates' }]);
});

const offer = { version: '1.2.0', notes: Array.from({ length: 12 }, (_, i) => `• ${i}`).join('\n'), url: 'u', size: 5 };

test('a found update opens its window over the watch screen; Później closes it', () => {
  const s = run(full(), { type: 'updateFound', release: offer }).state;
  assert.equal(s.overlay, 'update');
  assert.equal(s.update.phase, 'offer');
  assert.equal(run(s, key('right'), key('ok')).state.overlay, null);
  assert.equal(run(s, key('back')).state.update, null);
});

test('the update window waits for a profile to be picked and is not shown on the login screen', () => {
  const picking = run(full(), { type: 'profiles', profiles: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }], currentId: null, pick: true }, { type: 'updateFound', release: offer }).state;
  assert.equal(picking.overlay, 'profiles');
  assert.equal(run(full(), { type: 'logout' }, { type: 'updateFound', release: offer }).state.update, null);
});

test('notes scroll within their length; Zainstaluj starts the download and shows progress', () => {
  let s = run(full(), { type: 'updateFound', release: offer }).state;
  s = run(s, ...Array(10).fill(key('down'))).state;
  assert.equal(s.update.scroll, 12 - 9);
  const r = run(s, key('ok'));
  assert.deepEqual(r.effects.filter((e) => e.type === 'installUpdate'), [{ type: 'installUpdate', url: 'u', size: 5 }]);
  s = run(r.state, { type: 'updateProgress', percent: 45.4 }, key('ok'), key('left')).state;
  assert.equal(s.overlay, 'update', 'other keys wait during the download');
  assert.equal(run(s, key('back')).state.overlay, null, 'Back hides the window during the download');
  assert.equal(s.update.percent, 45);
  s = run(s, { type: 'updateResult', result: 'error' }).state;
  assert.equal(s.update.phase, 'error');
  assert.equal(run(s, key('ok')).state.overlay, null);
  const again = run(r.state, { type: 'updateResult', result: 'cancelled' }).state;
  assert.equal(again.overlay, 'update', 'the installer closed without installing: offer it again');
  assert.equal(again.update.phase, 'offer');
  assert.ok(run(again, key('ok')).effects.some((e) => e.type === 'installUpdate'));
});

test('a new offer does not replace a running download', () => {
  const s = run(full(), { type: 'updateFound', release: offer }, key('ok'), { type: 'updateFound', release: { ...offer, version: '1.3.0' } }).state;
  assert.equal(s.update.phase, 'download');
  assert.equal(s.update.version, '1.2.0');
});

test('subtitles: a row when the channel has any; left/right/OK step through them; a new channel forgets them', () => {
  const s = run(full(), { type: 'textTracks', langs: ['pl'], current: '' }).state;
  assert.deepEqual(optionsRows(s), ['previous', 'audio', 'subtitles', 'favorite', 'sleep', 'startOver']);
  const opened = run(s, key('menu'), key('down'), key('down'));
  assert.equal(optionsRows(opened.state)[opened.state.menuIndex], 'subtitles');
  assert.deepEqual(run(opened.state, key('left')).effects.filter((e) => e.type === 'cycleText'), [{ type: 'cycleText', dir: -1 }]);
  assert.deepEqual(run(opened.state, key('ok')).effects.filter((e) => e.type === 'cycleText'), [{ type: 'cycleText', dir: 1 }]);
  assert.deepEqual(run(s, key('up'), fire('zap')).state.subtitles, { langs: [], current: '' });
});

test('sleep timer: cycles from the options window, warns a minute before, any key cancels, silence exits', () => {
  const opened = run(full(), key('menu'), key('down'), key('down'), key('down'));
  assert.equal(optionsRows(opened.state)[opened.state.menuIndex], 'sleep');
  const set = run(opened.state, key('right'));
  assert.equal(set.state.sleepMinutes, 30);
  assert.deepEqual(set.effects.filter((e) => e.type === 'timer' && e.name === 'sleep'), [{ type: 'timer', name: 'sleep', ms: 29 * 60 * 1000 }]);
  assert.equal(run(opened.state, key('left')).state.sleepMinutes, 120, 'left wraps to the longest');
  const off = run(set.state, key('left'));
  assert.equal(off.state.sleepMinutes, 0);
  assert.equal(run(off.state, fire('sleep')).state.overlay, 'options', 'a timer of an earlier choice does nothing');

  const warned = run(set.state, key('back'), fire('sleep'));
  assert.equal(warned.state.overlay, 'sleep');
  assert.deepEqual(warned.effects.filter((e) => e.name === 'sleepExit'), [{ type: 'timer', name: 'sleepExit', ms: 60 * 1000 }]);
  assert.ok(run(warned.state, fire('sleepExit')).effects.some((e) => e.type === 'exit'));
  const kept = run(warned.state, key('down'));
  assert.equal(kept.state.overlay, null);
  assert.equal(kept.state.sleepMinutes, 0);
  assert.ok(!run(kept.state, fire('sleepExit')).effects.some((e) => e.type === 'exit'), 'a key in time keeps the app open');
  assert.equal(run(set.state, { type: 'logout' }).state.sleepMinutes, 0);
});

test('Przewodnik: from the rail with the filter from before it; keys go to the grid, Back closes, gridPlay switches', () => {
  const r = run(categorized(), key('ok'), key('left'), key('up'), key('up'), key('ok'));
  assert.equal(r.state.overlay, 'grid');
  assert.equal(r.state.filter, 'all');
  assert.ok(r.effects.some((e) => e.type === 'openGrid'));
  assert.deepEqual(run(r.state, key('right')).effects.filter((e) => e.type === 'gridKey'), [{ type: 'gridKey', key: 'right' }]);
  assert.equal(run(r.state, key('back')).state.overlay, null);
  const g = run(full(), key('guide')).state;
  const played = run(g, { type: 'gridPlay', id: 'a' });
  assert.equal(played.state.overlay, null);
  assert.equal(played.state.currentId, 'a');
  assert.ok(played.effects.some((e) => e.type === 'play' && e.id === 'a'));
  assert.equal(run(full(), { type: 'gridPlay', id: 'a' }).state.currentId, 'b', 'ignored once the grid is closed');
});

test('the archive: started from the grid on another channel; OK pauses, left/right seek, Back returns live', () => {
  const programme = { id: 'p9', title: 'Wydarzenia', start: 1000, end: 2000 };
  const watching = run(initialState(), { type: 'loggedIn' }, chans('a', 'b'), { type: 'start', id: 'a' }, key('guide')).state;
  let r = run(watching, { type: 'archiveStart', id: 'b', programme });
  assert.equal(r.state.overlay, null);
  assert.equal(r.state.currentId, 'b');
  assert.deepEqual(r.state.archive, { channelId: 'b', id: 'p9', title: 'Wydarzenia', start: 1000, end: 2000 });
  assert.deepEqual(r.effects.filter((e) => e.type === 'play'), [{ type: 'play', id: 'b' }]);
  assert.ok(r.state.banner);
  assert.ok(run(r.state, key('ok')).effects.some((e) => e.type === 'archivePause'));
  assert.deepEqual(run(r.state, key('left')).effects.find((e) => e.type === 'archiveSeek'), { type: 'archiveSeek', seconds: -30 });
  assert.deepEqual(run(r.state, key('right')).effects.find((e) => e.type === 'archiveSeek'), { type: 'archiveSeek', seconds: 30 });
  const paused = run(r.state, { type: 'archivePaused', paused: true }, { type: 'timer', name: 'banner' }).state;
  assert.equal(paused.banner, true, 'a paused archive keeps the banner');
  const back = run(r.state, key('back'));
  assert.equal(back.state.archive, null);
  assert.equal(back.state.exitArmed, false, 'Back leaves the archive, not the app');
  assert.deepEqual(back.effects.filter((e) => e.type === 'play'), [{ type: 'play', id: 'b' }]);
  const ended = run(r.state, { type: 'archiveEnded' });
  assert.equal(ended.state.archive, null);
  assert.ok(ended.effects.some((e) => e.type === 'play' && e.id === 'b'));
});

test('the archive on the playing channel plays again from there; zapping away plays the next channel live', () => {
  const programme = { id: 'p1', title: 'X', start: 1, end: 2 };
  const watching = run(initialState(), { type: 'loggedIn' }, chans('a', 'b'), { type: 'start', id: 'a' }).state;
  const r = run(watching, { type: 'archiveStart', id: 'a', programme });
  assert.equal(r.state.archive.channelId, 'a');
  assert.deepEqual(r.effects.filter((e) => e.type === 'play'), [{ type: 'play', id: 'a' }]);
  const zapped = run(r.state, key('up'), { type: 'timer', name: 'zap' }).state;
  assert.equal(zapped.archive, null);
  assert.notEqual(zapped.currentId, 'a');
});

test('Od początku: the last options row while live; OK asks main.js to start the programme on air', () => {
  const watching = run(initialState(), { type: 'loggedIn' }, chans('a'), { type: 'start', id: 'a' }).state;
  const open = run(watching, key('menu')).state;
  const rows = optionsRows(open);
  assert.equal(rows[rows.length - 1], 'startOver');
  const r = run({ ...open, menuIndex: rows.length - 1 }, key('ok'));
  assert.deepEqual(r.effects.find((e) => e.type === 'startOver'), { type: 'startOver', id: 'a' });
  assert.equal(r.state.overlay, null);
  const archived = run(watching, { type: 'archiveStart', id: 'a', programme: { id: '1', start: 1, end: 2 } }).state;
  assert.ok(!optionsRows(archived).includes('startOver'));
});

test('radio: Radio in the rail opens the station list (loading it once); OK plays a station instead of the TV', () => {
  const watching = run(initialState(), { type: 'loggedIn' }, chans('a', 'b'), { type: 'start', id: 'a' }).state;
  let r = run(watching, key('ok'), key('left'), key('up'), key('up'));
  r = run(r.state, key('down'), key('ok'));
  assert.equal(r.state.overlay, 'radio');
  assert.ok(r.effects.some((e) => e.type === 'loadRadio'));
  const stations = [{ id: 's1', title: 'RMF', group: 'G' }, { id: 's2', title: 'ZET', group: 'G' }];
  r = run(r.state, { type: 'radioStations', stations }, key('down'), key('ok'));
  assert.equal(r.state.radio, 's2');
  assert.equal(r.state.overlay, null);
  assert.deepEqual(r.effects.filter((e) => e.type === 'playRadio'), [{ type: 'playRadio', id: 's2' }]);
  const next = run(r.state, key('down'));
  assert.equal(next.state.radio, 's1', 'Down: the next station, round the list');
  const list = run(r.state, key('ok'));
  assert.equal(list.state.overlay, 'radio');
  assert.equal(list.state.radioIndex, 1, 'the list opens on the playing station');
  assert.ok(!list.effects.some((e) => e.type === 'loadRadio'), 'loaded once');
  const back = run(r.state, key('back'));
  assert.equal(back.state.radio, null);
  assert.equal(back.state.exitArmed, false);
  assert.deepEqual(back.effects.filter((e) => e.type === 'play'), [{ type: 'play', id: 'a' }]);
});

test('radio: choosing a channel, even the one that played, brings the TV back', () => {
  const watching = run(initialState(), { type: 'loggedIn' }, chans('a', 'b'), { type: 'start', id: 'a' }, { type: 'radioStations', stations: [{ id: 's1', title: 'R', group: 'G' }] }).state;
  const radio = { ...watching, radio: 's1' };
  for (const id of ['a', 'b']) {
    const r = run({ ...radio, overlay: 'grid' }, { type: 'gridPlay', id });
    assert.equal(r.state.radio, null);
    assert.deepEqual(r.effects.filter((e) => e.type === 'play'), [{ type: 'play', id }]);
  }
});

test('update notes: long lines wrap at spaces into screen lines, indented', async () => {
  const { noteLines, NOTES_WIDTH } = await import('../web/js/nav/update.js');
  const long = '• ' + 'słowo '.repeat(20).trim();
  const lines = noteLines(`Nowości:\n\n${long}`);
  assert.equal(lines[0], 'Nowości:');
  assert.equal(lines[1], '');
  assert.ok(lines.length > 3);
  assert.ok(lines.every((l) => l.length <= NOTES_WIDTH));
  assert.ok(lines.slice(3).every((l) => l.startsWith('  ')));
  assert.equal(lines.slice(2).map((l) => l.trim()).join(' '), long);
  assert.deepEqual(noteLines(''), []);
});

test('radio favourites: hold OK adds a station to Ulubione at the top (saved), again removes it', () => {
  const stations = [{ id: 's1', title: 'A', group: 'G' }, { id: 's2', title: 'B', group: 'G' }, { id: 's3', title: 'C', group: 'H' }];
  const open = { ...run(initialState(), { type: 'loggedIn' }, chans('a'), { type: 'start', id: 'a' }, { type: 'radioStations', stations }).state, overlay: 'radio', radioIndex: 2 };
  let r = run(open, key('okLong'));
  assert.deepEqual(r.state.radioFavorites, ['s3']);
  assert.deepEqual(radioList(r.state).map((st) => `${st.group}:${st.id}`), ['Ulubione:s3', 'G:s1', 'G:s2', 'H:s3']);
  assert.equal(r.state.radioIndex, 3, 'the cursor stays on the station');
  assert.ok(r.effects.some((e) => e.type === 'savePrefs'));
  r = run({ ...r.state, radioIndex: 0 }, key('okLong'));
  assert.deepEqual(r.state.radioFavorites, []);
  assert.equal(r.state.radioIndex, 2);
  const kept = run({ ...open, radioFavorites: ['s2'] }, { type: 'logout' }).state;
  assert.deepEqual(kept.radioFavorites, ['s2'], 'a device setting: logout keeps it');
});
