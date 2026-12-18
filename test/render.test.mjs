import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, reduce } from '../web/js/nav.js';
import { renderView } from '../web/js/ui/render.js';
import { railHtml } from '../web/js/ui/rail.js';
import { digitsHtml } from '../web/js/ui/digits.js';
import { optionsHtml } from '../web/js/ui/options.js';
import { settingValues, settingsHtml, QUALITY_LABELS, KID_LOCK_TEXT } from '../web/js/ui/settings.js';
import { aboutHtml, logoutHtml, profilesHtml, LOGOUT_QUESTION } from '../web/js/ui/menus.js';
import { EMPTY_FAVORITES } from '../web/js/ui/channelPanel.js';

const NAMES = ['login', 'banner', 'status', 'panel', 'schedule', 'rail', 'options', 'grid', 'menu', 'digits', 'radio'];
function fakeEl() {
  const classes = new Set();
  return { hidden: true, innerHTML: '', textContent: '', classes, classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } };
}
const channels = [
  { id: 'a', lcn: 1, name: 'Alfa', icon: '', homeOnly: false, categories: [{ id: '13', name: 'Sport', pos: 7 }] },
  { id: 'b', lcn: 2, name: 'Beta', icon: '', homeOnly: true, categories: [] },
];
const byId = new Map(channels.map((c) => [c.id, c]));
const key = (k) => ({ type: 'key', key: k });
// The real reducer makes the states, so the views see what the app produces. Rail: Wszystkie, Ulubione, Sport, Ustawienia.
function stateAfter(...events) {
  let s = initialState();
  for (const e of [{ type: 'loggedIn' }, { type: 'channels', channels }, { type: 'start', id: 'a' }, ...events]) s = reduce(s, e).state;
  return s;
}
const toSettings = [key('ok'), key('left'), key('down'), key('down'), key('down'), key('down'), key('ok')];
function draw(state, extra = {}) {
  const els = Object.fromEntries(NAMES.map((n) => [n, fakeEl()]));
  renderView(els, { state, byId, epg: new Map(), nowMs: 0, failure: null, scheduleItems: null, about: null, ...extra });
  return els;
}
const shown = (els) => NAMES.filter((n) => !els[n].hidden);

test('the login screen hides everything else', () => {
  assert.deepEqual(shown(draw(initialState())), ['login']);
});

test('after a start only the banner shows', () => {
  const els = draw(stateAfter());
  assert.deepEqual(shown(els), ['banner']);
  assert.match(els.banner.innerHTML, /Alfa/);
});

test('the status shows only over the channel that failed', () => {
  const els = draw(stateAfter(), { failure: { id: 'a', message: 'Nie udało się włączyć kanału' } });
  assert.equal(els.status.hidden, false);
  assert.equal(els.status.textContent, 'Nie udało się włączyć kanału');
  assert.equal(draw(stateAfter(), { failure: { id: 'b', message: 'x' } }).status.hidden, true);
});

test('the channel list marks favourites; beside it the menu as a strip of icons', () => {
  const els = draw(stateAfter({ type: 'favorites', ids: ['b'] }, key('ok')));
  assert.deepEqual(shown(els), ['panel', 'rail']);
  assert.ok(!els.panel.classes.has('with-rail'));
  assert.ok(els.rail.classes.has('is-collapsed'));
  assert.match(els.rail.innerHTML, /<div class="rail-item is-active"><svg class="i i-all"/);
  assert.doesNotMatch(els.rail.innerHTML, /is-cursor|Wszystkie/, 'icons only, no cursor');
  assert.match(els.panel.innerHTML, /<div class="p-title"><span>Wszystkie<\/span><span class="p-clock">\d\d:\d\d<\/span><\/div>/);
  assert.match(els.panel.innerHTML, /r-fav/);
  assert.match(els.panel.innerHTML, /r-home/);
});

test('the rail shows beside the list with the filters, the categories and Ustawienia', () => {
  const els = draw(stateAfter(key('ok'), key('left')));
  assert.deepEqual(shown(els), ['panel', 'rail']);
  assert.ok(els.panel.classes.has('with-rail'));
  assert.ok(!els.rail.classes.has('is-collapsed'));
  assert.match(els.rail.innerHTML, /Wszystkie[\s\S]*Ulubione[\s\S]*Sport[\s\S]*Ustawienia/);
});

test('an empty favourites preview tells how to add one', () => {
  const els = draw(stateAfter(key('ok'), key('left'), key('down')));
  assert.match(els.panel.innerHTML, /<div class="p-title"><span>Ulubione<\/span>/);
  assert.ok(els.panel.innerHTML.includes(EMPTY_FAVORITES));
});

test('the options window lists the previous channel, the audio track and the favourite action', () => {
  const s = stateAfter(key('up'), { type: 'timer', name: 'zap' }, { type: 'audioTracks', langs: ['pl', 'en'], current: 'en' }, key('okLong'));
  const els = draw(s);
  assert.deepEqual(shown(els), ['options']);
  assert.match(els.options.innerHTML, /i-back[^]*?<span class="m-label">Poprzedni kanał<\/span><span class="m-value">Alfa<\/span>/);
  assert.match(els.options.innerHTML, /i-audio[^]*?Dźwięk<\/span><span class="m-value">angielski</);
  assert.match(els.options.innerHTML, /i-star"[^]*?Dodaj do ulubionych/);
  assert.match(optionsHtml({ rows: ['favorite'], index: 0, previousName: '', audio: '', favorite: true }), /i-starFill[^]*Usuń z ulubionych/);
});

test('the settings show every row with its value; a kid profile says how to change it', () => {
  const profiles = [{ id: '5', name: 'Jan', isKid: false }, { id: '7', name: 'Dzieci', isKid: true }];
  const s = stateAfter({ type: 'profiles', profiles, currentId: '5' }, ...toSettings);
  const els = draw(s);
  assert.deepEqual(shown(els), ['menu']);
  for (const text of ['Ustawienia', 'Profil', 'Jan', 'Jakość obrazu', 'Automatyczna', 'Kanał startowy', 'Ostatni oglądany',
    'Kanały tylko w sieci operatora', 'Pokazuj', 'Informacje', 'Wyloguj']) assert.ok(els.menu.innerHTML.includes(text), text);
  assert.ok(!els.menu.innerHTML.includes('Uruchamiaj po włączeniu'));
  assert.ok(draw({ ...s, profileId: '7' }).menu.innerHTML.includes(KID_LOCK_TEXT));
  assert.ok(els.menu.classes.has('is-drawer'), 'settings open on the right');
  // The chosen row with a value to change shows the arrows; a row that opens something a chevron.
  const html = settingsHtml({ rows: ['quality', 'start', 'about'], index: 0, values: { quality: 'Najwyższa', start: 'Ostatni oglądany' } });
  assert.match(html, /is-cursor"><svg class="i i-quality"[^]*?<span class="m-value"><svg class="i i-left"[^]*?<\/svg>Najwyższa<svg class="i i-right"/);
  assert.match(html, /i-tv[^]*?<span class="m-value">Ostatni oglądany<\/span>/);
  assert.match(html, /i-info[^]*?<span class="m-value"><svg class="i i-right"/);
  assert.equal(KID_LOCK_TEXT, 'Zmiana profilu: wyloguj się i zaloguj ponownie');
});

test('settingValues names the start channel and marks the playing one', () => {
  const nameOf = (id) => ({ a: 'Alfa', b: 'Beta' })[id] || '';
  const s = { ...initialState(), currentId: 'a', startChannel: 'a' };
  assert.equal(settingValues(s, nameOf).start, 'Alfa (obecny)');
  assert.equal(settingValues({ ...s, startChannel: 'b' }, nameOf).start, 'Beta');
  assert.equal(settingValues({ ...s, startChannel: 'zz' }, nameOf).start, 'Ostatni oglądany');
  assert.equal(settingValues({ ...s, startChannel: 'last' }, nameOf).start, 'Ostatni oglądany');
  assert.deepEqual(QUALITY_LABELS, { auto: 'Automatyczna', max: 'Najwyższa', saver: 'Oszczędna' });
  assert.equal(settingValues({ ...s, quality: 'saver' }, nameOf).quality, 'Oszczędna');
  assert.equal(settingValues({ ...s, hideHomeOnly: true }, nameOf).homeOnly, 'Ukryj');
  assert.equal(settingValues({ ...s, autostart: { supported: true, on: true } }, nameOf).autostart, 'Tak');
  assert.equal(settingValues(s, nameOf).autostart, 'Nie');
});

test('the menu element also shows Informacje, the logout question and the profile picker', () => {
  const s = stateAfter(...toSettings);
  assert.match(draw({ ...s, overlay: 'about' }).menu.innerHTML, /Ładowanie…/);
  assert.match(draw({ ...s, overlay: 'about' }, { about: [['Android', '10']] }).menu.innerHTML, /Android[\s\S]*10/);
  const logout = draw({ ...s, overlay: 'logout' }).menu;
  assert.ok(logout.innerHTML.includes(LOGOUT_QUESTION));
  assert.ok(!logout.classes.has('is-drawer') && !logout.classes.has('is-list'), 'a question in the middle');
  assert.ok(draw({ ...s, overlay: 'about' }).menu.classes.has('is-drawer'));
  const picker = draw({ ...s, overlay: 'profiles', profiles: [{ id: '5', name: 'Jan' }, { id: '7', name: 'Ola', isKid: true }] });
  assert.match(picker.menu.innerHTML, /Wybierz profil/);
});

test('aboutHtml, logoutHtml and profilesHtml', () => {
  assert.match(aboutHtml([['Ostatni błąd', '<b>']]), /&lt;b&gt;/);
  assert.equal(LOGOUT_QUESTION, 'Wylogować się z aplikacji na tym urządzeniu?');
  assert.match(logoutHtml(), /OK<\/span><span>Tak<\/span>[^]*i-back[^]*<span>Nie<\/span>/);
  const html = profilesHtml({ profiles: [{ id: '5', name: 'jan', isKid: false }, { id: '7', name: 'Ola', isKid: true }], index: 1, currentId: '5' });
  assert.match(html, /<div class="t-letter">J<\/div>/);
  assert.match(html, /class="tile is-current"/);
  assert.match(html, /class="tile is-cursor">[\s\S]*<div class="t-kid">dziecięcy<\/div>/);
});

test('railHtml separates the groups and marks the cursor and the chosen filter', () => {
  const items = [{ key: 'all', label: 'Wszystkie' }, { key: 'fav', label: 'Ulubione' }, { key: 'cat:13', label: 'Sport' }, { key: 'guide', label: 'Przewodnik' }, { key: 'settings', label: 'Ustawienia' }];
  const html = railHtml({ items, index: 1, committed: 'all' });
  assert.equal(html.split('<div class="rail-sep"></div>').length - 1, 2);
  assert.match(html, /<div class="rail-item is-active"><svg class="i i-all"[^]*?<span class="ri-label">Wszystkie<\/span><\/div>/);
  assert.match(html, /<div class="rail-item is-cursor"><svg class="i i-star"[^]*?<span class="ri-label">Ulubione<\/span><\/div>/);
  assert.match(html, /<span class="ri-gap"><\/span><span class="ri-label">Sport/, 'a category has no icon of its own');
  const strip = railHtml({ items, index: -1, committed: 'cat:13', collapsed: true });
  assert.match(strip, /<div class="rail-item is-active"><svg class="i i-categories"/, 'the categories as one icon');
  assert.doesNotMatch(strip, /Sport|ri-label/);
  assert.equal(railHtml({ items: [items[0], items[1], items[3], items[4]], index: 0, committed: 'all' }).split('rail-sep').length - 1, 1);
});

test('digits show in the corner as they are typed', () => {
  assert.equal(digitsHtml('42'), '4 2 _');
  assert.equal(digitsHtml('1234'), '1 2 3 4');
  const els = draw(stateAfter(key('4'), key('2')));
  assert.equal(els.digits.hidden, false);
  assert.equal(els.digits.innerHTML, '4 2 _');
});

test('every view that shows API text escapes it', () => {
  const evil = '<img onerror=x>';
  const bad = [{ id: 'a', lcn: 1, name: evil, icon: '', homeOnly: false, categories: [] }];
  const panel = draw(stateAfter(key('ok')), { byId: new Map(bad.map((c) => [c.id, c])) }).panel.innerHTML;
  const profiles = profilesHtml({ profiles: [{ id: '5', name: evil }], index: 0, currentId: '5' });
  const options = optionsHtml({ rows: ['previous'], index: 0, previousName: evil, audio: '', favorite: false });
  const s = { ...initialState(), currentId: 'a', startChannel: 'a' };
  const values = settingValues(s, () => evil);
  const settings = settingsHtml({ rows: ['start'], index: 0, values });
  for (const html of [panel, profiles, options, settings]) {
    assert.ok(!html.includes('<img'), html);
    assert.ok(html.includes('&lt;img'), html);
  }
});

test('the grid draws the channels, the programmes, the cursor and the chosen programme, escaped', async () => {
  const { openGrid } = await import('../web/js/grid.js');
  const t = Date.UTC(2026, 11, 18, 18, 0);
  const epg = new Map([['a', [{ id: '1', title: '<Wiadomości>', short: 'Dziś & jutro', description: '', start: t - 600000, end: t + 1800000 }]]]);
  const s = stateAfter(key('guide'));
  const grid = openGrid({ channelIds: s.channelIds, currentId: s.currentId, nowMs: t });
  const els = draw(s, { grid, epg, nowMs: t });
  assert.equal(els.grid.hidden, false);
  assert.match(els.grid.innerHTML, /Przewodnik · dziś/);
  assert.match(els.grid.innerHTML, /class="g-cell is-cursor is-live"[^>]*>&lt;Wiadomości&gt;</);
  assert.match(els.grid.innerHTML, /Brak informacji o programie/, 'a channel without programmes');
  assert.match(draw(s, { grid, epg, nowMs: t, gridLoading: true }).grid.innerHTML, /Wczytywanie programu…/, 'while a past day loads');
  assert.match(els.grid.innerHTML, /<div class="g-desc">Dziś &amp; jutro<\/div>/);
  assert.equal(draw(stateAfter(), { grid, epg, nowMs: t }).grid.hidden, true);
});

test('the channel list says what Left and Right do; not while the rail is open', () => {
  const hint = draw(stateAfter(key('ok'))).panel.innerHTML.split('<div class="p-hint">')[1];
  assert.match(hint, /i-left[^]*<span>Menu<\/span>[^]*i-right[^]*<span>Program<\/span>[^]*OK<\/span><span>przytrzymaj: ulubione<\/span>/);
  assert.doesNotMatch(draw(stateAfter(key('ok'), key('left'))).panel.innerHTML, /p-hint/);
});

test('the banner of an archived programme: its air time, the position in it, pause and the keys', () => {
  const s = stateAfter({ type: 'archiveStart', id: 'a', programme: { id: '9', title: '<Wydarzenia>', start: 0, end: 900000 } }, { type: 'archivePaused', paused: true });
  const html = draw(s, { archiveClock: { pos: 125, duration: 900, paused: true } }).banner.innerHTML;
  assert.match(html, /<span class="b-arch"><svg class="i i-archive"[^]*?<\/svg>Archiwum<\/span>/);
  assert.match(html, /&lt;Wydarzenia&gt;/);
  assert.match(html, /width:14%/);
  assert.match(html, /i-pause[^]*Pauza[^]*2:05 \/ 15:00/);
  assert.match(html, /OK<\/span><span>Wznów<\/span>[^]*<span>30 s<\/span>[^]*<span>Na żywo<\/span>/);
  assert.match(draw({ ...s, archivePaused: false }, { archiveClock: { pos: 1, duration: 900, paused: false } }).banner.innerHTML, /i-play[^]*OK<\/span><span>Pauza<\/span>/);
  assert.doesNotMatch(draw(stateAfter()).banner.innerHTML, /Archiwum/);
});

test('the grid marks past programmes and those in the archive, and says what OK does', async () => {
  const { openGrid, gridKey } = await import('../web/js/grid.js');
  const t = Date.UTC(2026, 11, 18, 18, 0);
  const epg = new Map([['a', [
    { id: '1', title: 'Stare', short: '', description: '', start: t - 7200000, end: t - 3600000, catchup: true },
    { id: '2', title: 'Bez', short: '', description: '', start: t - 3600000, end: t - 600000, catchup: false },
    { id: '3', title: 'Teraz', short: '', description: '', start: t - 600000, end: t + 1800000, catchup: true },
  ]]]);
  const s = stateAfter(key('guide'));
  const ctx = { channelIds: s.channelIds, epg, nowMs: t };
  let grid = openGrid({ channelIds: s.channelIds, currentId: s.currentId, nowMs: t });
  grid = gridKey(grid, 'left', ctx).grid;
  grid = gridKey(grid, 'left', ctx).grid;
  const html = draw(s, { grid, epg, nowMs: t }).grid.innerHTML;
  assert.match(html, /class="g-cell is-cursor is-past"[^>]*><svg class="i i-archive"[^]*?<\/svg>Stare</);
  assert.match(html, /class="g-cell is-past"[^>]*>Bez</);
  assert.match(html, /OK<\/span><span>oglądaj z archiwum<\/span>/);
});

test('radio: the station list with group names, the playing mark, and the station screen instead of the banner', () => {
  const stations = [{ id: 's1', title: 'RMF <FM>', group: 'Główne' }, { id: 's2', title: 'ZET', group: 'Główne' }, { id: 's3', title: 'Łódź', group: 'Lokalne' }];
  const s = stateAfter({ type: 'radioStations', stations });
  const list = draw({ ...s, overlay: 'radio', radioIndex: 2, radio: 's1' }).menu.innerHTML;
  assert.equal(list.split('m-group').length - 1, 2);
  assert.match(list, /RMF &lt;FM&gt;<\/span><svg class="i i-audio m-playing"/);
  assert.ok(draw({ ...s, overlay: 'radio' }).menu.classes.has('is-list'), 'the station list on the left');
  assert.match(list, /class="m-row is-cursor"><span class="m-label">Łódź/);
  assert.match(draw({ ...s, overlay: 'radio', radioStations: null }).menu.innerHTML, /Wczytywanie stacji/);
  const radioById = new Map([['s1', { id: 's1', title: 'RMF FM', group: 'Główne', logo: 'https://img/1.png' }]]);
  const els = draw({ ...s, radio: 's1', banner: true }, { radioById });
  assert.equal(els.radio.hidden, false);
  assert.match(els.radio.innerHTML, /<img class="ra-logo" src="https:\/\/img\/1.png"/);
  assert.equal(els.banner.hidden, true);
});
