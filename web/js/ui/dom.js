// Small rendering helpers shared by the views.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

export function iconUrl(icon) {
  return /^https?:\/\//.test(icon || '') ? icon : '';
}

// The channel's logo on a tile of one size (an empty tile without a logo, so the rows line up).
export function logo(channel) {
  const url = iconUrl(channel.icon);
  return `<span class="logo">${url ? `<img src="${esc(url)}" alt="">` : ''}</span>`;
}

// Index range [from, to) of `rows` items that keeps `cursor` near the middle.
export function visibleWindow(length, cursor, rows) {
  if (length <= rows) return [0, length];
  const start = Math.min(Math.max(0, cursor - Math.floor(rows / 2)), length - rows);
  return [start, start + rows];
}
