import { esc, visibleWindow } from './dom.js';
import { formatTime } from '../epg.js';

export const SCHEDULE_ROWS = 8;

export function scheduleHtml({ channel, items, index }) {
  const head = `<div class="s-head">${esc(channel ? channel.name : '')} – program dnia</div>`;
  if (items === null) return `${head}<div class="s-empty">Ładowanie…</div>`;
  if (!items.length) return `${head}<div class="s-empty">Brak informacji o programie</div>`;
  const [from, to] = visibleWindow(items.length, index, SCHEDULE_ROWS);
  const rows = items.slice(from, to).map((p, i) => {
    const cls = ['s-row', `is-${p.state}`, from + i === index ? 'is-cursor' : ''].filter(Boolean).join(' ');
    const badge = p.state === 'now' ? '<span class="s-badge">TERAZ</span>' : '';
    return `<div class="${cls}"><span class="s-time">${formatTime(p.start)}</span><span class="s-title">${esc(p.title)}</span>${badge}</div>`;
  }).join('');
  const selected = items[index];
  const desc = selected
    ? `<div class="s-desc">${esc(selected.short)}${selected.description ? `<br>${esc(selected.description)}` : ''}</div>`
    : '';
  return head + rows + desc;
}
