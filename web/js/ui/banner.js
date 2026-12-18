import { esc, logo } from './dom.js';
import { formatTime, progress } from '../epg.js';

export function bannerHtml({ channel, now, next, nowMs, withDescription, favorite = false }) {
  if (!channel) return '';
  const marks = (channel.homeOnly ? '<span class="b-home">⌂</span>' : '') + (favorite ? '<span class="b-fav">★</span>' : '');
  const head = `<div class="b-head"><span class="b-lcn">${channel.lcn}</span>${logo(channel)}<span class="b-name">${esc(channel.name)}</span>${marks}<span class="b-clock">${formatTime(nowMs)}</span></div>`;
  const current = now
    ? `<div class="b-now"><span class="b-time">${formatTime(now.start)}–${formatTime(now.end)}</span> <span class="b-title">${esc(now.title)}</span></div>`
      + `<div class="bar"><i style="width:${Math.round(progress(now, nowMs) * 100)}%"></i></div>`
    : '<div class="b-empty">Brak informacji o programie</div>';
  const upcoming = next ? `<div class="b-next">Potem: ${formatTime(next.start)} ${esc(next.title)}</div>` : '';
  const text = now && (now.short || now.description);
  const details = withDescription && text ? `<div class="b-desc">${esc(text)}</div>` : '';
  return head + current + upcoming + details;
}
