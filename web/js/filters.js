// Channel lists for the panel, the rail and zapping: visibility (channels limited to the operator's network can be
// hidden), the chosen filter (all / favourites / one category) and channel numbers. Pure.
export const FILTER_ALL = 'all';
export const FILTER_FAV = 'fav';
export const RAIL_SETTINGS = 'settings';
export const RAIL_GUIDE = 'guide';
export const RAIL_RADIO = 'radio';

// What navigation keeps of a channel. Channels come sorted by number (channels.js); one without a number is
// numbered by its position.
export function catalogEntry(c, index = 0) {
  return {
    id: String(c.id),
    lcn: Number(c.lcn) || index + 1,
    homeOnly: Boolean(c.homeOnly),
    categories: Array.isArray(c.categories) ? c.categories : [],
  };
}

export function visible(catalog, hideHomeOnly) {
  return hideHomeOnly ? catalog.filter((c) => !c.homeOnly) : catalog;
}

export function filterIds(catalog, { filter, favorites, hideHomeOnly }) {
  const list = visible(catalog, hideHomeOnly);
  if (filter === FILTER_FAV) {
    const fav = new Set(favorites);
    return list.filter((c) => fav.has(c.id)).map((c) => c.id);
  }
  if (typeof filter === 'string' && filter.startsWith('cat:')) {
    const id = filter.slice(4);
    return list.filter((c) => c.categories.some((k) => k.id === id)).map((c) => c.id);
  }
  return list.map((c) => c.id);
}

// Rail entries in order: all, favourites, the categories that have a visible channel (by pos), settings.
export function railItems(catalog, { hideHomeOnly }) {
  const cats = new Map();
  for (const c of visible(catalog, hideHomeOnly)) {
    for (const k of c.categories) if (!cats.has(k.id)) cats.set(k.id, k);
  }
  const sorted = [...cats.values()].sort((a, b) => a.pos - b.pos || a.name.localeCompare(b.name));
  return [
    { key: RAIL_GUIDE, label: 'Przewodnik' },
    { key: RAIL_RADIO, label: 'Radio' },
    { key: FILTER_ALL, label: 'Wszystkie' },
    { key: FILTER_FAV, label: 'Ulubione' },
    ...sorted.map((k) => ({ key: `cat:${k.id}`, label: k.name })),
    { key: RAIL_SETTINGS, label: 'Ustawienia' },
  ];
}

// Next/previous id in `ids` (number order) with wrap-around. From a channel outside the list: the nearest listed
// number in that direction (wrapping); from an unknown channel: the first.
export function stepIn(ids, catalog, currentId, delta) {
  if (!ids.length) return null;
  const i = ids.indexOf(String(currentId));
  if (i >= 0) {
    const n = ids.length;
    return ids[(((i + delta) % n) + n) % n];
  }
  const lcnOf = new Map(catalog.map((c) => [c.id, c.lcn]));
  const from = lcnOf.get(String(currentId));
  if (from === undefined) return ids[0];
  if (delta > 0) return ids.find((id) => lcnOf.get(id) > from) ?? ids[0];
  return [...ids].reverse().find((id) => lcnOf.get(id) < from) ?? ids[ids.length - 1];
}

// The visible channel with this number; the rail's filter does not apply.
export function idByNumber(catalog, number, hideHomeOnly) {
  const n = Number(number);
  const found = visible(catalog, hideHomeOnly).find((c) => c.lcn === n);
  return found ? found.id : null;
}
