import test from 'node:test';
import assert from 'node:assert/strict';
import { openGrid, gridKey, gridView, programmeAt, SLOT_MS, WINDOW_MS, GRID_ROWS } from '../web/js/grid.js';
import { ARCHIVE_MS } from '../web/js/archive.js';

const H = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 18, 18, 0); // 18:00
const NOW = T0 + 10 * 60 * 1000; // 18:10
const prog = (id, startMin, lenMin) => ({ id, title: id, start: T0 + startMin * 60000, end: T0 + (startMin + lenMin) * 60000 });
const epg = new Map([
  ['a', [prog('a1', -30, 60), prog('a2', 30, 90), prog('a3', 120, 30), prog('a4', 150, 120)]],
  ['b', [prog('b1', 0, 15), prog('b2', 15, 45), prog('b3', 60, 60)]],
  ['c', []],
]);
const channelIds = ['a', 'b', 'c'];
const ctx = { channelIds, epg, nowMs: NOW };
const press = (g, ...keys) => keys.reduce((acc, k) => gridKey(acc.grid, k, ctx), { grid: g, play: null });

test('opens on the playing channel at now, the window from the current half hour', () => {
  const g = openGrid({ channelIds, currentId: 'b', nowMs: NOW });
  assert.equal(g.row, 1);
  assert.equal(g.from, T0);
  assert.equal(programmeAt(epg.get('b'), g.at).id, 'b1');
});

test('right and left step through programmes; left goes on into the past', () => {
  let g = openGrid({ channelIds, currentId: 'a', nowMs: NOW });
  g = press(g, 'right').grid;
  assert.equal(programmeAt(epg.get('a'), g.at).id, 'a2');
  g = press(g, 'right', 'right').grid;
  assert.equal(programmeAt(epg.get('a'), g.at).id, 'a4');
  assert.ok(g.from > T0 && g.at < g.from + WINDOW_MS, 'the window follows the cursor');
  assert.equal(press(g, 'right').grid.at, g.at, 'no programme after the last one');
  g = press(g, 'left', 'left', 'left').grid;
  assert.equal(programmeAt(epg.get('a'), g.at).id, 'a1');
  assert.equal(g.at, T0 - 30 * 60000, 'at the start of the programme');
  assert.equal(g.from, T0 - SLOT_MS, 'the window followed it into the past');
  g = press(g, 'left').grid;
  assert.equal(g.at, T0 - 30 * 60000 - 1, 'before any programme: just before the first one, in no programme');
  assert.equal(programmeAt(epg.get('a'), g.at), null);
});

test("left stops at the archive's reach, seven days back", () => {
  let g = openGrid({ channelIds, currentId: 'c', nowMs: NOW });
  for (let i = 0; i < 7 * 48 + 5; i++) g = press(g, 'left').grid;
  assert.equal(g.at, NOW - ARCHIVE_MS);
  assert.ok(g.from <= g.at && g.from > NOW - ARCHIVE_MS - SLOT_MS);
});

test('OK on a past programme in the archive plays it from there; not one outside it', () => {
  const past = { ...prog('p1', -120, 60), catchup: true };
  const ep = new Map([['a', [past, { ...prog('p2', -60, 30), catchup: false }, prog('a1', -30, 60)]]]);
  const c = { channelIds: ['a'], epg: ep, nowMs: NOW };
  let g = openGrid({ channelIds: ['a'], currentId: 'a', nowMs: NOW });
  g = gridKey(g, 'left', c).grid; // p2
  assert.deepEqual(gridKey(g, 'ok', c), { grid: g, play: null, archive: null });
  g = gridKey(g, 'left', c).grid; // p1
  const r = gridKey(g, 'ok', c);
  assert.equal(r.archive, past);
  const v = gridView(g, c).rows[0].cells;
  assert.deepEqual(v.map((x) => [x.programme.id, x.past, x.archive]), [['p1', true, true], ['p2', true, false], ['a1', false, false]]);
});

test('up and down keep the time; a channel without programmes still moves in half hours', () => {
  let g = press(openGrid({ channelIds, currentId: 'a', nowMs: NOW }), 'right').grid; // a2 from 18:30
  g = press(g, 'down').grid;
  assert.equal(programmeAt(epg.get('b'), g.at).id, 'b2', 'the programme on b at the same moment');
  g = press(g, 'down', 'down').grid;
  assert.equal(g.row, 2, 'stops at the last row');
  assert.equal(press(g, 'right').grid.at, g.at + SLOT_MS);
});

test('OK switches only to a programme on air', () => {
  const g = openGrid({ channelIds, currentId: 'a', nowMs: NOW });
  assert.equal(press(g, 'ok').play, 'a');
  assert.equal(press(g, 'right', 'ok').play, null);
});

test('the view places programmes in the window and marks the cursor, live ones and now', () => {
  const v = gridView(openGrid({ channelIds, currentId: 'a', nowMs: NOW }), ctx);
  const a = v.rows[0];
  assert.equal(a.cells[0].left, 0, 'a1 started before the window');
  assert.equal(a.cells[0].width, 0.5 / 2);
  assert.ok(a.cells[0].cursor && a.cells[0].live);
  assert.equal(v.rows[2].empty, true);
  assert.equal(v.now, (10 * 60000) / WINDOW_MS);
  assert.equal(v.selected.id, 'a1');
  assert.deepEqual(v.slots, [T0, T0 + SLOT_MS, T0 + 2 * SLOT_MS, T0 + 3 * SLOT_MS]);
});

test('the rows scroll to keep the cursor visible', () => {
  const many = Array.from({ length: 20 }, (_, i) => String(i));
  const c = { channelIds: many, epg: new Map(), nowMs: NOW };
  let g = openGrid({ channelIds: many, currentId: '0', nowMs: NOW });
  assert.equal(g.top, 0);
  for (let i = 0; i < 12; i += 1) g = gridKey(g, 'down', c).grid;
  assert.equal(g.row, 12);
  assert.equal(g.top, 12 - GRID_ROWS + 1);
  assert.equal(gridView(g, c).rows.length, GRID_ROWS);
  assert.equal(H, 2 * SLOT_MS);
});

test('day jumps: a digit goes that many days back at the same time (0: now), ◄◄ ►► a day, within the archive', () => {
  const DAY = 24 * H;
  const g = openGrid({ channelIds, currentId: 'a', nowMs: NOW });
  assert.equal(press(g, '2').grid.at, NOW - 2 * DAY);
  assert.equal(press(g, '2', '0').grid.at, NOW);
  assert.equal(press(g, '7').grid.at, NOW - ARCHIVE_MS, 'no further than the archive');
  assert.equal(press(g, 'dayBack', 'dayBack').grid.at, NOW - 2 * DAY);
  assert.equal(press(g, '3', 'dayForward').grid.at, NOW - 2 * DAY);
  const r = press(g, '1');
  assert.ok(r.grid.from <= r.grid.at && r.grid.at < r.grid.from + WINDOW_MS, 'the window follows');
  assert.equal(r.grid.row, g.row);
});
