// Radio stations: groups (vod/rows of the radio row) of items (vod/items) that the service's own player plays as
// plain audio (customPlayer 'radio', externalUri on the service's audio host). Pure.

export const RADIO_ROW = '15';

// The service answers lists as objects keyed "0", "1", … or as arrays.
export const listOf = (body) => (Array.isArray(body) ? body : body && typeof body === 'object' ? Object.values(body) : []);

// groups: [{ title, items }] → [{ id, title, group, logo, uri }] in order, each station once.
export function parseStations(groups) {
  const seen = new Set();
  const out = [];
  for (const g of groups || []) {
    for (const i of listOf(g.items)) {
      if (!i || i.customPlayer !== 'radio' || typeof i.externalUri !== 'string' || !/^https:\/\//.test(i.externalUri)) continue;
      const id = String(i.productId ?? i.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, title: String(i.title || ''), group: String(g.title || ''), logo: typeof i.imageUrl === 'string' ? i.imageUrl : '', uri: i.externalUri });
    }
  }
  return out;
}
