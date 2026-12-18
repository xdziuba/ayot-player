import { esc, logo, visibleWindow } from './dom.js';
import { nowNext, progress, formatTime } from '../epg.js';

export const PANEL_ROWS = 8;
// Says what the side keys do: nothing on the screen shows that Left opens the menu.
export const PANEL_HINT = '◄ Menu i przewodnik · ► Program kanału';
export const EMPTY_FAVORITES = 'Przytrzymaj OK na kanale, aby dodać go do ulubionych';

// title: the list's filter; emptyText: shown instead of rows when there are none; favorites: a Set of channel ids.
export function panelHtml({ channels, cursorId, currentId, epg, nowMs, title = '', emptyText = '', favorites = new Set() }) {
  const head = title ? `<div class="p-title"><span>${esc(title)}</span><span class="p-clock">${formatTime(nowMs)}</span></div>` : '';
  const hint = cursorId === null ? '' : `<div class="p-hint">${PANEL_HINT}</div>`; // no cursor: the rail is open
  if (!channels.length) return `${head}<div class="p-empty">${esc(emptyText)}</div>${hint}`;
  const cursor = Math.max(0, channels.findIndex((c) => c.id === cursorId));
  const [from, to] = visibleWindow(channels.length, cursor, PANEL_ROWS);
  return head + channels.slice(from, to).map((c) => {
    const { now } = nowNext(epg.get(c.id), nowMs);
    const cls = ['row', c.id === cursorId ? 'is-cursor' : '', c.id === currentId ? 'is-playing' : ''].filter(Boolean).join(' ');
    const bar = now ? `<div class="bar"><i style="width:${Math.round(progress(now, nowMs) * 100)}%"></i></div>` : '';
    const marks = (c.homeOnly ? '<span class="r-home">⌂</span>' : '') + (favorites.has(c.id) ? '<span class="r-fav">★</span>' : '');
    return `<div class="${cls}"><span class="r-lcn">${c.lcn}</span>${logo(c)}`
      + `<div class="r-text"><div class="r-name">${esc(c.name)}</div><div class="r-now">${now ? esc(now.title) : '—'}</div>${bar}</div>${marks}</div>`;
  }).join('') + hint;
}
