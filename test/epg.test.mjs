process.env.TZ = 'Europe/Warsaw';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEpg, mergeEpg, pruneEpg, nowNext, progress, daySchedule, formatTime } from '../web/js/epg.js';

const at = (h, m = 0, day = 7) => new Date(2026, 11, day, h, m).getTime();
const sec = (ms) => ms / 1000;

const rows = [
  {
    channelId: 173,
    programs: [
      { i: 2, s: sec(at(20, 5)), e: 10, n: 'Pogoda', sd: 'prognoza', d: '' },
      { i: 1, s: sec(at(19, 30)), e: 35, n: 'Wiadomości', sd: 'serwis', d: 'opis' },
      { i: 3, s: sec(at(20, 15)), e: 105, n: 'Film' },
    ],
  },
  { channelId: 174, programs: [] },
  null,
];

test('parseEpg converts seconds and minutes to ms, keys by string id and sorts by start', () => {
  const epg = parseEpg(rows);
  assert.deepEqual([...epg.keys()], ['173', '174']);
  const p = epg.get('173');
  assert.deepEqual(p.map((x) => x.title), ['Wiadomości', 'Pogoda', 'Film']);
  assert.deepEqual(p[0], { id: '1', start: at(19, 30), end: at(20, 5), title: 'Wiadomości', short: 'serwis', description: 'opis', catchup: false });
  assert.equal(p[2].short, '');
  assert.equal(p[2].description, '');
  assert.deepEqual(epg.get('174'), []);
});

test('nowNext finds the current and the next programme', () => {
  const p = parseEpg(rows).get('173');
  const r = nowNext(p, at(19, 50));
  assert.equal(r.now.title, 'Wiadomości');
  assert.equal(r.next.title, 'Pogoda');
});

test('nowNext before the first programme returns no current and the upcoming one', () => {
  const r = nowNext(parseEpg(rows).get('173'), at(19, 0));
  assert.equal(r.now, null);
  assert.equal(r.next.title, 'Wiadomości');
});

test('nowNext after the last programme or without data returns nulls', () => {
  assert.deepEqual(nowNext(parseEpg(rows).get('173'), at(23, 0)), { now: null, next: null });
  assert.deepEqual(nowNext(undefined, at(19, 0)), { now: null, next: null });
});

test('progress is the elapsed share of the programme, clamped to 0..1', () => {
  const p = { start: at(19, 30), end: at(20, 0) };
  assert.equal(progress(p, at(19, 45)), 0.5);
  assert.equal(progress(p, at(19, 0)), 0);
  assert.equal(progress(p, at(21, 0)), 1);
  assert.equal(progress(null, at(19, 45)), 0);
});

test('daySchedule spans 00:00 today to 06:00 tomorrow and marks past, now and future', () => {
  const programs = [
    { id: 'y', start: at(23, 0, 6), end: at(23, 30, 6), title: 'Wczoraj' },
    { id: 'p', start: at(8, 0), end: at(9, 0), title: 'Rano' },
    { id: 'a', start: at(19, 30), end: at(20, 5), title: 'Wiadomości' },
    { id: 'b', start: at(20, 5), end: at(20, 15), title: 'Pogoda' },
    { id: 'c', start: at(5, 0, 8), end: at(5, 30, 8), title: 'Jutro rano' },
    { id: 'd', start: at(7, 0, 8), end: at(8, 0, 8), title: 'Za późno' },
  ];
  const items = daySchedule(programs, at(20, 0));
  assert.deepEqual(items.map((p) => [p.id, p.state]), [['p', 'past'], ['a', 'now'], ['b', 'future'], ['c', 'future']]);
  assert.deepEqual(daySchedule(undefined, at(20, 0)), []);
});

test('daySchedule ends at 06:00 local time tomorrow even on a DST change day', () => {
  const nowMs = new Date(2026, 9, 25, 12).getTime();
  const programs = [
    { id: 'in', start: new Date(2026, 9, 26, 5, 30).getTime(), end: new Date(2026, 9, 26, 6, 0).getTime(), title: 'Przed szóstą' },
    { id: 'out', start: new Date(2026, 9, 26, 6, 0).getTime(), end: new Date(2026, 9, 26, 6, 30).getTime(), title: 'Po szóstej' },
  ];
  assert.deepEqual(daySchedule(programs, nowMs).map((p) => p.id), ['in']);
});

test('mergeEpg replaces programmes with the same start and keeps them ordered', () => {
  const target = new Map([['1', [{ id: 'old', start: 100, end: 200, title: 'stary' }]]]);
  const incoming = new Map([
    ['1', [{ id: 'new', start: 100, end: 200, title: 'nowy' }, { id: 'x', start: 50, end: 100, title: 'wcześniej' }]],
    ['2', []],
  ]);
  assert.equal(mergeEpg(target, incoming), target);
  assert.deepEqual(target.get('1').map((p) => p.id), ['x', 'new']);
  assert.equal(target.has('2'), false);
});

test('mergeEpg replaces a programme whose start time moved instead of keeping both', () => {
  const p = (id, h1, m1, h2, m2) => ({ id, start: at(h1, m1), end: at(h2, m2), title: id });
  const target = new Map([['1', [p('early', 8, 0, 10, 0), p('A', 10, 0, 11, 0), p('B', 11, 0, 12, 0), p('C', 12, 0, 13, 0), p('D', 13, 0, 14, 0)]]]);
  const incoming = new Map([['1', [p('A', 10, 0, 11, 0), p('B2', 11, 10, 12, 10), p('C2', 12, 10, 13, 0)]]]);
  mergeEpg(target, incoming);
  assert.deepEqual(target.get('1').map((x) => x.id), ['early', 'A', 'B2', 'C2', 'D']);
});

test('mergeEpg keeps programmes outside the incoming window and of other channels', () => {
  const target = new Map([
    ['1', [{ id: 'before', start: 0, end: 100 }, { id: 'inside', start: 150, end: 250 }, { id: 'after', start: 300, end: 400 }]],
    ['2', [{ id: 'other', start: 150, end: 250 }]],
  ]);
  mergeEpg(target, new Map([['1', [{ id: 'n1', start: 100, end: 200 }, { id: 'n2', start: 200, end: 300 }]]]));
  assert.deepEqual(target.get('1').map((x) => x.id), ['before', 'n1', 'n2', 'after']);
  assert.deepEqual(target.get('2').map((x) => x.id), ['other']);
});

test('mergeEpg leaves a channel unchanged when its incoming list is empty', () => {
  const target = new Map([['1', [{ id: 'kept', start: 100, end: 200 }]]]);
  mergeEpg(target, new Map([['1', []]]));
  assert.deepEqual(target.get('1').map((x) => x.id), ['kept']);
});

test('parseEpg drops programmes without a numeric start or duration', () => {
  const epg = parseEpg([{
    channelId: 5,
    programs: [
      { i: 1, s: sec(at(10)), e: 30, n: 'ok' },
      { i: 2, e: 30, n: 'no start' },
      { i: 3, s: sec(at(11)), n: 'no duration' },
      { i: 4, s: 'soon', e: 30, n: 'text start' },
      { i: 5, s: sec(at(12)), e: null, n: 'null duration' },
    ],
  }]);
  assert.deepEqual(epg.get('5').map((x) => x.title), ['ok']);
});

test('pruneEpg drops programmes that ended before the cutoff', () => {
  const epg = new Map([['1', [{ id: 'a', start: 0, end: 100 }, { id: 'b', start: 100, end: 300 }]]]);
  pruneEpg(epg, 150);
  assert.deepEqual(epg.get('1').map((p) => p.id), ['b']);
});

test('formatTime pads hours and minutes', () => {
  assert.equal(formatTime(at(9, 5)), '09:05');
  assert.equal(formatTime(at(23, 59)), '23:59');
});
