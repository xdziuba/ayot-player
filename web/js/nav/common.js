// Shared pieces of the navigation reducer: timers, the banner, the playing channel, the lists, exit, the panel.
import { filterIds, stepIn, FILTER_ALL } from '../filters.js';

export const BANNER_MS = 4000;
export const PANEL_IDLE_MS = 15000;
export const EXIT_WINDOW_MS = 2000;
export const EXIT_HINT = 'Naciśnij ponownie, aby wyjść';
// Overlays that close by themselves after PANEL_IDLE_MS without a key.
export const PANEL_OVERLAYS = new Set(['channels', 'schedule', 'rail', 'options', 'radio']);
export const NO_AUDIO = Object.freeze({ langs: [], current: '' });

export const timer = (name, ms) => ({ type: 'timer', name, ms });

// Przewodnik: main.js keeps the grid itself (it needs the EPG); navigation only routes keys to it.
export function openGrid(s, fx) {
  s.overlay = 'grid';
  s.banner = false;
  fx.push({ type: 'openGrid' });
}
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function showBanner(s, fx, details) {
  s.banner = true;
  s.details = details;
  fx.push(timer('banner', BANNER_MS));
}

// Makes `id` the playing channel; the one playing before becomes the previous channel.
export function setCurrent(s, id, fx) {
  if (id === null) return;
  if (id === s.currentId) {
    if (s.radio) {
      s.radio = null; // back to the TV
      fx.push({ type: 'play', id });
    }
    return;
  }
  s.radio = null;
  s.archive = null; // another channel plays live
  s.archivePaused = false;
  s.previousId = s.currentId;
  s.currentId = id;
  s.audio = NO_AUDIO; // the new channel reports its own tracks
  s.subtitles = NO_AUDIO;
  fx.push({ type: 'play', id });
}

// Back to the channel that played before the last change (the two swap).
export function goPrevious(s, fx) {
  if (s.previousId !== null && s.catalog.some((c) => c.id === s.previousId)) switchTo(s, s.previousId, fx);
}

export function commitZap(s, fx) {
  if (s.pendingId !== null) setCurrent(s, s.pendingId, fx);
  s.pendingId = null;
}

export function switchTo(s, id, fx) {
  s.overlay = null;
  s.pendingId = null;
  setCurrent(s, id, fx);
  showBanner(s, fx, false);
}

// The list in effect: the chosen filter's channels, or every visible channel while that filter is empty — except in
// the rail's preview, which shows a filter as it is (empty included), but not beside Ustawienia. Keeps the panel
// cursor on a listed channel.
export function recomputeLists(s, preview = s.overlay === 'rail') {
  const base = { favorites: s.favorites, hideHomeOnly: s.hideHomeOnly };
  const wanted = filterIds(s.catalog, { ...base, filter: s.filter });
  const useWanted = wanted.length > 0 || preview;
  s.activeFilter = useWanted ? s.filter : FILTER_ALL;
  s.channelIds = useWanted ? wanted : filterIds(s.catalog, { ...base, filter: FILTER_ALL });
  if (s.cursorId !== null && !s.channelIds.includes(s.cursorId)) s.cursorId = stepIn(s.channelIds, s.catalog, s.cursorId, 1);
}

export function armExit(s, fx) {
  if (s.exitArmed) {
    fx.push({ type: 'exit' });
    return;
  }
  s.exitArmed = true;
  fx.push({ type: 'toast', text: EXIT_HINT, ms: EXIT_WINDOW_MS }, timer('exit', EXIT_WINDOW_MS));
}

// Opens the channel list on the playing channel (or the nearest listed one), committing a pending zap first.
export function openChannels(s, fx) {
  commitZap(s, fx);
  s.overlay = 'channels';
  s.cursorId = s.channelIds.includes(s.currentId) ? s.currentId : stepIn(s.channelIds, s.catalog, s.currentId, 1);
  s.banner = false;
  fx.push(timer('panel', PANEL_IDLE_MS));
}

// Closes the panel. Leaving the rail without choosing keeps the filter that was in effect before it.
export function closePanel(s) {
  if (s.overlay === 'rail') s.filter = s.railFrom;
  if (s.overlay === 'radio') {
    s.overlay = null;
    return;
  }
  s.overlay = null;
  recomputeLists(s);
}
