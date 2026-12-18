import { esc, visibleWindow } from './dom.js';

export const RADIO_ROWS = 6;
export const RADIO_LOADING = 'Wczytywanie stacji…';
export const RADIO_LIST_HINT = 'Przytrzymaj OK: dodaj do ulubionych / usuń';
export const RADIO_HINT = '▲ ▼ zmiana stacji · OK lista stacji · Wstecz telewizja';

// The station list: a window of rows around the cursor, each group's name above its first station.
export function radioListHtml({ stations, index, playing }) {
  const head = '<div class="m-title">Radio</div>';
  if (!stations) return `${head}<div class="m-text">${RADIO_LOADING}</div>`;
  if (!stations.length) return `${head}<div class="m-text">Brak stacji</div>`;
  const [from, to] = visibleWindow(stations.length, index, RADIO_ROWS);
  return head + stations.slice(from, to).map((st, k) => {
    const i = from + k;
    const group = i === from || stations[i - 1].group !== st.group ? `<div class="m-group">${esc(st.group)}</div>` : '';
    return `${group}<div class="m-row${i === index ? ' is-cursor' : ''}"><span class="m-label">${esc(st.title)}</span>${st.id === playing ? '<span class="m-value">♪</span>' : ''}</div>`;
  }).join('') + `<div class="m-hint">${RADIO_LIST_HINT}</div>`;
}

// The screen while a station plays: its logo, name and group, and the keys.
export function radioHtml(station) {
  if (!station) return '';
  const logo = station.logo ? `<img class="ra-logo" src="${esc(station.logo)}" alt="">` : '';
  return `<div class="ra-card">${logo}<div class="ra-name">${esc(station.title)}</div><div class="ra-group">Radio · ${esc(station.group)}</div><div class="ra-hint">${RADIO_HINT}</div></div>`;
}
