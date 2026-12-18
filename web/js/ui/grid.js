import { esc, logo } from './dom.js';
import { icon, keyHint } from './icons.js';
import { formatTime } from '../epg.js';
import { inArchive } from '../archive.js';

const DAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];

// What OK does on the chosen programme.
function hint(p, nowMs) {
  if (p.start <= nowMs && nowMs < p.end) return keyHint(['ok'], 'oglądaj');
  if (p.end <= nowMs && inArchive(p, nowMs)) return keyHint(['ok'], 'oglądaj z archiwum');
  if (p.end <= nowMs) return '<span class="g-hint">Brak w archiwum</span>';
  return '';
}

// view: gridView(); byId: channel id -> channel; nowMs: the clock.
export function gridHtml({ view, byId, nowMs, loading = false }) {
  const pct = (x) => `${(x * 100).toFixed(3)}%`;
  const day = new Date(view.slots[0]);
  const today = new Date(nowMs).toDateString() === day.toDateString();
  const date = today ? 'dziś' : `${DAYS[day.getDay()]} ${day.getDate()}.${String(day.getMonth() + 1).padStart(2, '0')}`;
  const head = `<div class="g-head"><span class="g-day">Przewodnik · ${date}</span><span class="g-keys">${keyHint(['left', 'right'], 'czas')}<span class="kh"><span class="key">1–7</span><span>dni wstecz</span></span><span class="kh"><span class="key">0</span><span>teraz</span></span></span><span class="g-clock">${formatTime(nowMs)}</span></div>`;
  const ruler = `<div class="g-ruler"><span class="g-names"></span><span class="g-track">${view.slots
    .map((t, k) => `<span class="g-slot" style="left:${pct(k / 4)}">${formatTime(t)}</span>`).join('')}</span></div>`;
  const nowLine = view.now === null ? '' : `<i class="g-now" style="left:${pct(view.now)}"></i>`;
  const rows = view.rows.map((r) => {
    const c = byId.get(r.id);
    const name = c ? `<span class="g-lcn">${c.lcn}</span>${logo(c)}<span class="g-name">${esc(c.name)}</span>` : '';
    const cells = r.empty
      ? `<span class="g-cell g-none${r.cursor ? ' is-cursor' : ''}" style="left:0;width:100%">${loading ? 'Wczytywanie programu…' : 'Brak informacji o programie'}</span>`
      : r.cells.map((x) => `<span class="g-cell${x.cursor ? ' is-cursor' : ''}${x.live ? ' is-live' : ''}${x.past ? ' is-past' : ''}" style="left:${pct(x.left)};width:${pct(x.width)}">${x.archive ? icon('archive') : ''}${esc(x.programme.title)}</span>`).join('');
    return `<div class="g-row${r.cursor ? ' is-row' : ''}"><span class="g-names">${name}</span><span class="g-track">${cells}${nowLine}</span></div>`;
  }).join('');
  const p = view.selected;
  const text = p && (p.short || p.description);
  const foot = p
    ? `<div class="g-foot"><div class="g-sel"><span class="g-time">${formatTime(p.start)}–${formatTime(p.end)}</span> ${esc(p.title)}${hint(p, nowMs)}</div>${text ? `<div class="g-desc">${esc(text)}</div>` : ''}</div>`
    : '<div class="g-foot"></div>';
  return head + ruler + rows + foot;
}
