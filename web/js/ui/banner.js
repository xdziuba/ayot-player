import { esc, logo } from './dom.js';
import { formatTime, progress } from '../epg.js';
import { icon, keyHint } from './icons.js';

const clock = (seconds) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const mm = String(Math.floor((t % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(t % 60).padStart(2, '0')}`;
};

// A programme from the archive: its title and air time, the position in its recording, pause and the keys.
export function archiveBannerHtml({ channel, archive, clock: c, nowMs }) {
  const head = `<div class="b-head"><span class="b-lcn">${channel.lcn}</span>${logo(channel)}<span class="b-name">${esc(channel.name)}</span><span class="b-clock">${formatTime(nowMs)}</span></div>`;
  const pos = c && c.duration ? Math.min(1, c.pos / c.duration) : 0;
  const paused = Boolean(c && c.paused);
  return head
    + `<div class="b-now"><span class="b-arch">${icon('archive')}Archiwum</span><span class="b-time">${formatTime(archive.start)}–${formatTime(archive.end)}</span><span class="b-title">${esc(archive.title)}</span></div>`
    + `<div class="b-play">${icon(paused ? 'pause' : 'play')}${paused ? '<span class="b-paused">Pauza</span>' : ''}<div class="bar"><i style="width:${Math.round(pos * 100)}%"></i></div>`
    + `<span class="b-pos">${c ? `${clock(c.pos)} / ${clock(c.duration)}` : ''}</span></div>`
    + `<div class="b-keys">${keyHint(['ok'], paused ? 'Wznów' : 'Pauza')}${keyHint(['left', 'right'], '30 s')}${keyHint(['back'], 'Na żywo')}</div>`;
}

export function bannerHtml({ channel, now, next, nowMs, withDescription, favorite = false }) {
  if (!channel) return '';
  const marks = (favorite ? icon('starFill', 'b-fav') : '') + (channel.homeOnly ? icon('home', 'b-home') : '');
  const head = `<div class="b-head"><span class="b-lcn">${channel.lcn}</span>${logo(channel)}<span class="b-name">${esc(channel.name)}</span>${marks ? `<span class="b-marks">${marks}</span>` : ''}<span class="b-clock">${formatTime(nowMs)}</span></div>`;
  const current = now
    ? `<div class="b-now"><span class="b-time">${formatTime(now.start)}–${formatTime(now.end)}</span> <span class="b-title">${esc(now.title)}</span></div>`
      + `<div class="bar"><i style="width:${Math.round(progress(now, nowMs) * 100)}%"></i></div>`
    : '<div class="b-empty">Brak informacji o programie</div>';
  const upcoming = next ? `<div class="b-next">Potem: ${formatTime(next.start)} ${esc(next.title)}</div>` : '';
  const text = now && (now.short || now.description);
  const details = withDescription && text ? `<div class="b-desc">${esc(text)}</div>` : '';
  return head + current + upcoming + details;
}
