import { esc } from './dom.js';
import { RAIL_SETTINGS } from '../filters.js';

const isCategory = (item) => Boolean(item) && item.key.startsWith('cat:');

// The rail of filters: Wszystkie, Ulubione | categories | Ustawienia. `committed` is the filter chosen before.
export function railHtml({ items, index, committed }) {
  return items.map((item, i) => {
    const groupStart = (isCategory(item) && !isCategory(items[i - 1])) || item.key === RAIL_SETTINGS;
    const cls = ['rail-item', i === index ? 'is-cursor' : '', item.key === committed ? 'is-active' : ''].filter(Boolean).join(' ');
    return `${groupStart ? '<div class="rail-sep"></div>' : ''}<div class="${cls}">${esc(item.label)}</div>`;
  }).join('');
}
