import { esc } from './dom.js';
import { RAIL_SETTINGS, FILTER_ALL } from '../filters.js';

const isCategory = (item) => Boolean(item) && item.key.startsWith('cat:');

// The rail: Przewodnik, Radio | Wszystkie, Ulubione | categories | Ustawienia. `committed` is the filter chosen before.
export function railHtml({ items, index, committed }) {
  return items.map((item, i) => {
    const prev = items[i - 1];
    const groupStart = (isCategory(item) && !isCategory(prev)) || item.key === RAIL_SETTINGS || (item.key === FILTER_ALL && i > 0);
    const cls = ['rail-item', i === index ? 'is-cursor' : '', item.key === committed ? 'is-active' : ''].filter(Boolean).join(' ');
    return `${groupStart ? '<div class="rail-sep"></div>' : ''}<div class="${cls}">${esc(item.label)}</div>`;
  }).join('');
}
