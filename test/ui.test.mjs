import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, iconUrl, visibleWindow } from '../web/js/ui/dom.js';
import { bannerHtml } from '../web/js/ui/banner.js';
import { panelHtml, PANEL_ROWS, EMPTY_FAVORITES } from '../web/js/ui/channelPanel.js';
import { scheduleHtml } from '../web/js/ui/schedule.js';

const at = (h, m = 0) => new Date(2026, 11, 7, h, m).getTime();
const channel = { id: '1', lcn: 1, name: 'TVP1 HD', icon: '' };
const now = { id: 'n', start: at(19, 30), end: at(20, 0), title: 'Wiadomości <live>', short: 'Serwis', description: '' };
const next = { id: 'x', start: at(20, 0), end: at(20, 10), title: 'Pogoda', short: '', description: '' };

test('esc escapes HTML special characters', () => {
  assert.equal(esc(`<b>"Tom & Jerry's"</b>`), '&lt;b&gt;&quot;Tom &amp; Jerry&#39;s&quot;&lt;/b&gt;');
  assert.equal(esc(null), '');
});

test('iconUrl accepts absolute http(s) URLs only', () => {
  assert.equal(iconUrl('https://cdn.example.test/logo/1.png'), 'https://cdn.example.test/logo/1.png');
  assert.equal(iconUrl('/logo/1.png'), '');
  assert.equal(iconUrl('javascript:alert(1)'), '');
  assert.equal(iconUrl('//evil.example/x.png'), '');
  assert.equal(iconUrl(''), '');
  assert.equal(iconUrl(undefined), '');
});

test('visibleWindow keeps the cursor centred and clamps at the edges', () => {
  assert.deepEqual(visibleWindow(5, 2, 9), [0, 5]);
  assert.deepEqual(visibleWindow(100, 0, 9), [0, 9]);
  assert.deepEqual(visibleWindow(100, 50, 9), [46, 55]);
  assert.deepEqual(visibleWindow(100, 99, 9), [91, 100]);
});

test('bannerHtml shows channel, times, progress and the next programme', () => {
  const html = bannerHtml({ channel, now, next, nowMs: at(19, 45), withDescription: false });
  assert.match(html, /TVP1 HD/);
  assert.match(html, /19:30–20:00/);
  assert.match(html, /Wiadomości &lt;live&gt;/);
  assert.match(html, /width:50%/);
  assert.match(html, /Potem: 20:00 Pogoda/);
  assert.doesNotMatch(html, /Serwis/);
  assert.match(bannerHtml({ channel, now, next, nowMs: at(19, 45), withDescription: true }), /Serwis/);
});

test('bannerHtml says when there is no programme information', () => {
  assert.match(bannerHtml({ channel, now: null, next: null, nowMs: at(19, 45), withDescription: false }), /Brak informacji o programie/);
  assert.equal(bannerHtml({ channel: undefined, now: null, next: null, nowMs: 0, withDescription: false }), '');
});

test('panelHtml renders a window of rows and marks the cursor and the playing channel', () => {
  const channels = Array.from({ length: 30 }, (_, i) => ({ id: String(i + 1), lcn: i + 1, name: `K${i + 1}`, icon: '' }));
  const epg = new Map([['15', [now]]]);
  const html = panelHtml({ channels, cursorId: '15', currentId: '14', epg, nowMs: at(19, 45) });
  const rows = html.split('<div class="row').slice(1);
  assert.equal(rows.length, PANEL_ROWS);
  assert.ok(rows.find((r) => r.startsWith(' is-cursor')).includes('>K15<'));
  assert.ok(rows.find((r) => r.startsWith(' is-playing')).includes('>K14<'));
  assert.match(html, /Wiadomości &lt;live&gt;/);
});

test('scheduleHtml shows loading, empty and filled states', () => {
  assert.match(scheduleHtml({ channel, items: null, index: 0 }), /Ładowanie…/);
  assert.match(scheduleHtml({ channel, items: [], index: 0 }), /Brak informacji o programie/);
  const items = [
    { ...now, id: 'a', state: 'past', start: at(18), title: 'Stary' },
    { ...now, id: 'b', state: 'now', description: 'Pełny opis' },
    { ...next, id: 'c', state: 'future' },
  ];
  const html = scheduleHtml({ channel, items, index: 1 });
  assert.match(html, /TVP1 HD – program dnia/);
  assert.match(html, /class="s-row is-past"/);
  assert.match(html, /class="s-row is-now is-cursor"/);
  assert.match(html, /TERAZ/);
  assert.match(html, /Pełny opis/);
});

test('panelHtml shows the title and marks favourites and channels limited to the operator network', () => {
  const channels = [{ id: '1', lcn: 1, name: 'A', icon: '', homeOnly: true }, { id: '2', lcn: 2, name: 'B', icon: '' }];
  const html = panelHtml({ channels, cursorId: '1', currentId: '1', epg: new Map(), nowMs: 0, title: 'Ulubione', favorites: new Set(['2']) });
  assert.match(html, /^<div class="p-title"><span>Ulubione<\/span><span class="p-clock">\d\d:\d\d<\/span><\/div>/);
  const [a, b] = html.split('<div class="row').slice(1);
  assert.match(a, /<svg class="i i-home r-home"/);
  assert.match(a, /<svg class="i i-play r-play"/, 'the channel playing');
  assert.doesNotMatch(a, /r-fav/);
  assert.match(b, /<svg class="i i-starFill r-fav"/);
  assert.doesNotMatch(b, /r-play/);
  assert.doesNotMatch(b, /r-home/);
});

test('panelHtml explains an empty list', () => {
  assert.equal(PANEL_ROWS, 7);
  const html = panelHtml({ channels: [], cursorId: null, currentId: null, epg: new Map(), nowMs: 0, title: 'Ulubione', emptyText: EMPTY_FAVORITES });
  assert.ok(html.includes('<div class="p-empty">Przytrzymaj OK na kanale, aby dodać go do ulubionych</div>'));
});

test('bannerHtml marks a favourite and a channel limited to the operator network', () => {
  const html = bannerHtml({ channel: { ...channel, homeOnly: true }, now: null, next: null, nowMs: 0, withDescription: false, favorite: true });
  assert.match(html, /<svg class="i i-home b-home"/);
  assert.match(html, /<svg class="i i-starFill b-fav"/);
  assert.doesNotMatch(bannerHtml({ channel, now: null, next: null, nowMs: 0, withDescription: false }), /b-home|b-fav/);
});
