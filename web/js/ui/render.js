// Draws every element of the page from the navigation state and the data main.js holds; keeps no state of its own.
import { nowNext } from '../epg.js';
import { railItems, FILTER_FAV } from '../filters.js';
import { optionsRows, settingsRows } from '../nav/menus.js';
import { bannerHtml, archiveBannerHtml } from './banner.js';
import { panelHtml, EMPTY_FAVORITES } from './channelPanel.js';
import { scheduleHtml } from './schedule.js';
import { railHtml } from './rail.js';
import { optionsHtml } from './options.js';
import { settingsHtml, settingValues } from './settings.js';
import { aboutHtml, logoutHtml, profilesHtml, sleepHtml } from './menus.js';
import { digitsHtml } from './digits.js';
import { updateHtml } from './update.js';
import { gridHtml } from './grid.js';
import { gridView } from '../grid.js';
import { radioListHtml, radioHtml } from './radio.js';
import { radioList } from '../nav/radio.js';

const PANEL_VIEWS = new Set(['channels', 'schedule', 'rail']);
const MENU_VIEWS = new Set(['settings', 'about', 'logout', 'profiles', 'update', 'sleep', 'radio']);
// Settings open as a panel on the right, the station list on the left, questions in the middle.
const DRAWER_VIEWS = new Set(['settings', 'about', 'profiles']);

// Shows or hides `node`; its HTML is built only when it shows.
function draw(node, visible, html) {
  node.hidden = !visible;
  if (visible) node.innerHTML = html();
}

export function renderView(els, { state: s, byId, epg, nowMs, failure, scheduleItems, about, grid = null, archiveClock = null, radioById = new Map(), gridLoading = false }) {
  const watch = s.screen === 'watch';
  const favorites = new Set(s.favorites);
  const nameOf = (id) => (byId.get(id) ? byId.get(id).name : '');
  els.login.hidden = s.screen !== 'login';

  const shownId = s.pendingId ?? s.currentId;
  const shown = byId.get(shownId);
  draw(els.radio, watch && Boolean(s.radio), () => radioHtml(radioById.get(s.radio)));
  draw(els.banner, watch && s.banner && !s.overlay && !s.radio && Boolean(shown), () => {
    if (s.archive && s.archive.channelId === shown.id) return archiveBannerHtml({ channel: shown, archive: s.archive, clock: archiveClock, nowMs });
    const { now, next } = nowNext(epg.get(shown.id), nowMs);
    return bannerHtml({ channel: shown, now, next, nowMs, withDescription: s.details, favorite: favorites.has(shown.id) });
  });

  const statusOn = Boolean(failure) && watch && !s.overlay && failure.id === shownId;
  els.status.hidden = !statusOn;
  if (statusOn) els.status.textContent = failure.message;

  const items = railItems(s.catalog, s);
  const onRail = s.overlay === 'rail';
  const listed = watch && PANEL_VIEWS.has(s.overlay);
  els.panel.classList.toggle('with-rail', onRail);
  els.rail.classList.toggle('is-collapsed', !onRail);
  draw(els.panel, listed, () => panelHtml({
    channels: s.channelIds.map((id) => byId.get(id)).filter(Boolean),
    cursorId: onRail ? null : s.cursorId,
    currentId: s.currentId,
    epg,
    nowMs,
    favorites,
    title: (items.find((i) => i.key === s.activeFilter) || items[0]).label,
    emptyText: s.activeFilter === FILTER_FAV ? EMPTY_FAVORITES : '',
  }));
  draw(els.schedule, watch && s.overlay === 'schedule',
    () => scheduleHtml({ channel: byId.get(s.cursorId), items: scheduleItems, index: s.scheduleIndex }));
  // Beside the list a strip of icons; Left opens it into the rail.
  draw(els.rail, listed, () => (onRail
    ? railHtml({ items, index: s.railIndex, committed: s.railFrom })
    : railHtml({ items, index: -1, committed: s.activeFilter, collapsed: true })));
  draw(els.options, watch && s.overlay === 'options', () => optionsHtml({
    rows: optionsRows(s),
    index: s.menuIndex,
    previousName: nameOf(s.previousId),
    audio: s.audio.current,
    subtitles: s.subtitles.current,
    sleepMinutes: s.sleepMinutes,
    favorite: favorites.has(s.currentId),
  }));
  draw(els.grid, watch && s.overlay === 'grid' && Boolean(grid),
    () => gridHtml({ view: gridView(grid, { channelIds: s.channelIds, epg, nowMs }), byId, nowMs, loading: gridLoading }));
  els.menu.classList.toggle('is-drawer', DRAWER_VIEWS.has(s.overlay));
  els.menu.classList.toggle('is-list', s.overlay === 'radio');
  draw(els.menu, watch && MENU_VIEWS.has(s.overlay), () => menuHtml(s, about, nameOf));
  draw(els.digits, watch && Boolean(s.digits), () => digitsHtml(s.digits));
}

function menuHtml(s, about, nameOf) {
  switch (s.overlay) {
    case 'settings':
      return settingsHtml({ rows: settingsRows(s), index: s.menuIndex, values: settingValues(s, nameOf) });
    case 'about':
      return aboutHtml(about);
    case 'logout':
      return logoutHtml();
    case 'update':
      return updateHtml(s.update);
    case 'sleep':
      return sleepHtml();
    case 'radio':
      return radioListHtml({ stations: s.radioStations && radioList(s), index: s.radioIndex, playing: s.radio });
    default:
      return profilesHtml({ profiles: s.profiles, index: s.menuIndex, currentId: s.profileId });
  }
}
