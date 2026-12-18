// The programme grid (Przewodnik): channels in rows, a 2-hour window of time in columns. Pure: main.js keeps
// the grid state and passes the EPG; the cursor is a channel row and a moment `at` inside the chosen programme.
import { ARCHIVE_MS, inArchive } from './archive.js';

export const SLOT_MS = 30 * 60 * 1000;
export const WINDOW_MS = 4 * SLOT_MS;
export const GRID_ROWS = 7;
export const DAY_MS = 24 * 60 * 60 * 1000;

const floorSlot = (ms) => Math.floor(ms / SLOT_MS) * SLOT_MS;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const horizon = (epg) => Math.max(0, ...[...epg.values()].map((list) => (list.length ? list[list.length - 1].end : 0)));

export function programmeAt(programs, at) {
  return (programs || []).find((p) => p.start <= at && at < p.end) || null;
}

// The window keeps `at` inside it, never starting before the archive's reach.
function placed(g, nowMs) {
  let { from } = g;
  const first = floorSlot(nowMs - ARCHIVE_MS);
  if (g.at < from) from = floorSlot(g.at);
  else if (g.at >= from + WINDOW_MS) from = floorSlot(g.at) - SLOT_MS;
  return { ...g, from: Math.max(first, from) };
}

function scrolled(g) {
  const top = clamp(g.top, g.row - GRID_ROWS + 1, g.row);
  return { ...g, top: Math.max(0, top) };
}

export function openGrid({ channelIds, currentId, nowMs }) {
  const row = Math.max(0, channelIds.indexOf(currentId));
  return scrolled({ row, top: row - Math.floor(GRID_ROWS / 2), at: nowMs, from: floorSlot(nowMs) });
}

// Keys other than Back (the navigation closes the grid). Returns { grid, play, archive }: play is a channel id to
// switch to, archive a programme of the cursor's channel to play from the archive.
export function gridKey(g, key, { channelIds, epg, nowMs }) {
  if (!channelIds.length) return { grid: g, play: null, archive: null };
  const row = clamp(g.row, 0, channelIds.length - 1);
  const id = channelIds[row];
  const programs = epg.get(id) || [];
  const at = Math.max(g.at, nowMs - ARCHIVE_MS);
  const p = programmeAt(programs, at);
  const lastEnd = programs.length ? programs[programs.length - 1].end : at;
  let next = { ...g, row, at };
  switch (key) {
    case 'up':
    case 'down':
      next.row = clamp(row + (key === 'down' ? 1 : -1), 0, channelIds.length - 1);
      break;
    case 'right': {
      // Within a channel's own programmes; past them (or without any) in half hours while any channel has data.
      const step = p ? p.end : at + SLOT_MS;
      if (step < lastEnd || (!p && step < horizon(epg))) next.at = step;
      break;
    }
    case 'left': {
      const before = p ? p.start - 1 : at - SLOT_MS;
      const prev = programmeAt(programs, before);
      next.at = Math.max(nowMs - ARCHIVE_MS, prev ? prev.start : before);
      break;
    }
    // A day at a time (◄◄ ►►), or a digit: that many days before now (0: now), at the same time of day.
    case 'dayBack':
    case 'dayForward':
      next.at = key === 'dayBack' ? at - DAY_MS : Math.min(at + DAY_MS, Math.max(nowMs, horizon(epg) - 1));
      next.at = Math.max(nowMs - ARCHIVE_MS, next.at);
      break;
    case '0': case '1': case '2': case '3': case '4': case '5': case '6': case '7':
      next.at = Math.max(nowMs - ARCHIVE_MS, nowMs - Number(key) * DAY_MS);
      break;
    case 'ok':
      if (p && p.start <= nowMs && nowMs < p.end) return { grid: next, play: id, archive: null };
      if (p && p.end <= nowMs && inArchive(p, nowMs)) return { grid: next, play: null, archive: p };
      return { grid: next, play: null, archive: null };
    default:
      return { grid: next, play: null, archive: null };
  }
  return { grid: scrolled(placed(next, nowMs)), play: null, archive: null };
}

// What the grid draws: the visible rows with each programme's place in the window (0–1), the cursor's programme.
export function gridView(g, { channelIds, epg, nowMs }) {
  const { at } = g;
  const end = g.from + WINDOW_MS;
  const rows = channelIds.slice(g.top, g.top + GRID_ROWS).map((id, i) => {
    const programs = epg.get(id) || [];
    const chosen = g.top + i === g.row ? programmeAt(programs, at) : null;
    const cells = programs
      .filter((p) => p.end > g.from && p.start < end)
      .map((p) => ({
        programme: p,
        left: (Math.max(p.start, g.from) - g.from) / WINDOW_MS,
        width: (Math.min(p.end, end) - Math.max(p.start, g.from)) / WINDOW_MS,
        cursor: p === chosen,
        live: p.start <= nowMs && nowMs < p.end,
        past: p.end <= nowMs,
        archive: p.end <= nowMs && inArchive(p, nowMs),
      }));
    return { id, cells, cursor: g.top + i === g.row, empty: !cells.length };
  });
  const selectedRow = channelIds[g.row];
  return {
    rows,
    slots: [0, 1, 2, 3].map((k) => g.from + k * SLOT_MS),
    now: nowMs >= g.from && nowMs < end ? (nowMs - g.from) / WINDOW_MS : null,
    selected: selectedRow === undefined ? null : programmeAt(epg.get(selectedRow), at),
  };
}
