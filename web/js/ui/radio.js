import { esc, visibleWindow } from './dom.js';
import { icon, keyHint } from './icons.js';

export const RADIO_ROWS = 7;
export const RADIO_LOADING = 'Wczytywanie stacji…';
const LIST_HINT = keyHint(['ok'], 'przytrzymaj: ulubione');
const HINT = keyHint(['up', 'down'], 'zmiana stacji') + keyHint(['ok'], 'lista stacji') + keyHint(['back'], 'telewizja');

// The station list: a window of rows around the cursor, each group's name above its first station.
export function radioListHtml({ stations, index, playing }) {
  const head = `<div class="m-title">${icon('radio')} Radio</div>`;
  if (!stations) return `${head}<div class="m-text">${RADIO_LOADING}</div>`;
  if (!stations.length) return `${head}<div class="m-text">Brak stacji</div>`;
  const [from, to] = visibleWindow(stations.length, index, RADIO_ROWS);
  return head + stations.slice(from, to).map((st, k) => {
    const i = from + k;
    const group = i === from || stations[i - 1].group !== st.group ? `<div class="m-group">${esc(st.group)}</div>` : '';
    return `${group}<div class="m-row${i === index ? ' is-cursor' : ''}"><span class="m-label">${esc(st.title)}</span>${st.id === playing ? icon('audio', 'm-playing') : ''}</div>`;
  }).join('') + `<div class="m-hint">${LIST_HINT}</div>`;
}

// The screen while a station plays: its logo, name and group, and the keys.
export function radioHtml(station) {
  if (!station) return '';
  const logo = station.logo ? `<img class="ra-logo" src="${esc(station.logo)}" alt="">` : `<div class="ra-none">${icon('radio')}</div>`;
  return `<div class="ra-card">${logo}<div class="ra-name">${esc(station.title)}</div><div class="ra-group">Radio · ${esc(station.group)}</div><div class="ra-hint">${HINT}</div></div>`;
}
