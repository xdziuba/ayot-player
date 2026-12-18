import { esc, logo, visibleWindow } from './dom.js';
import { nowNext, progress, formatTime } from '../epg.js';
import { icon, keyHint } from './icons.js';

export const PANEL_ROWS = 7;
export const EMPTY_FAVORITES = 'Przytrzymaj OK na kanale, aby dodać go do ulubionych';

// What the side keys do: Left opens the menu, Right the channel's day, a held OK a favourite.
export function panelHint() {
  return `<div class="p-hint">${keyHint(['left'], 'Menu')}${keyHint(['right'], 'Program')}${keyHint(['ok'], 'przytrzymaj: ulubione')}</div>`;
}

// title: the list's filter; emptyText: shown instead of rows when there are none; favorites: a Set of channel ids.
export function panelHtml({ channels, cursorId, currentId, epg, nowMs, title = '', emptyText = '', favorites = new Set() }) {
  const head = title ? `<div class="p-title"><span>${esc(title)}</span><span class="p-clock">${formatTime(nowMs)}</span></div>` : '';
  const hint = cursorId === null ? '' : panelHint(); // no cursor: the rail is open
  if (!channels.length) return `${head}<div class="p-empty">${esc(emptyText)}</div>${hint}`;
  const cursor = Math.max(0, channels.findIndex((c) => c.id === cursorId));
  const [from, to] = visibleWindow(channels.length, cursor, PANEL_ROWS);
  return head + channels.slice(from, to).map((c) => {
    const { now } = nowNext(epg.get(c.id), nowMs);
    const playing = c.id === currentId;
    const cls = ['row', c.id === cursorId ? 'is-cursor' : '', playing ? 'is-playing' : ''].filter(Boolean).join(' ');
    const bar = now ? `<div class="bar"><i style="width:${Math.round(progress(now, nowMs) * 100)}%"></i></div>` : '';
    const marks = (favorites.has(c.id) ? icon('starFill', 'r-fav') : '') + (c.homeOnly ? icon('home', 'r-home') : '');
    return `<div class="${cls}"><span class="r-lcn">${c.lcn}</span>${logo(c)}<div class="r-text">`
      + `<div class="r-name"><span class="r-title">${esc(c.name)}</span>${playing ? icon('play', 'r-play') : ''}${marks ? `<span class="r-marks">${marks}</span>` : ''}</div>`
      + `<div class="r-now">${now ? esc(now.title) : '—'}</div>${bar}</div></div>`;
  }).join('') + hint;
}
