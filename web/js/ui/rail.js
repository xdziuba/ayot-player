import { esc } from './dom.js';
import { icon } from './icons.js';
import { RAIL_SETTINGS, RAIL_GUIDE, RAIL_RADIO, FILTER_ALL, FILTER_FAV } from '../filters.js';

const isCategory = (item) => Boolean(item) && item.key.startsWith('cat:');
const ICONS = { [RAIL_GUIDE]: 'guide', [RAIL_RADIO]: 'radio', [FILTER_ALL]: 'all', [FILTER_FAV]: 'star', [RAIL_SETTINGS]: 'settings' };

// The rail: Przewodnik, Radio | Wszystkie, Ulubione | categories | Ustawienia. `committed` is the filter in effect.
// Collapsed (beside the channel list): icons only, the categories as one, no cursor.
export function railHtml({ items, index, committed, collapsed = false }) {
  if (collapsed) {
    const shown = items.filter((item) => !isCategory(item));
    const cats = items.some(isCategory);
    return shown.map((item) => {
      const sep = item.key === FILTER_ALL || item.key === RAIL_SETTINGS ? '<div class="rail-sep"></div>' : '';
      const catIcon = item.key === RAIL_SETTINGS && cats
        ? `<div class="rail-item${committed.startsWith('cat:') ? ' is-active' : ''}">${icon('categories')}</div>` : '';
      return `${catIcon}${sep}<div class="rail-item${item.key === committed ? ' is-active' : ''}">${icon(ICONS[item.key])}</div>`;
    }).join('');
  }
  return items.map((item, i) => {
    const prev = items[i - 1];
    const groupStart = (isCategory(item) && !isCategory(prev)) || item.key === RAIL_SETTINGS || (item.key === FILTER_ALL && i > 0);
    const cls = ['rail-item', i === index ? 'is-cursor' : '', item.key === committed ? 'is-active' : ''].filter(Boolean).join(' ');
    const mark = ICONS[item.key] ? icon(ICONS[item.key]) : '<span class="ri-gap"></span>';
    return `${groupStart ? '<div class="rail-sep"></div>' : ''}<div class="${cls}">${mark}<span class="ri-label">${esc(item.label)}</span></div>`;
  }).join('');
}
