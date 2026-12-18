// Keys of the channel panel: the list, the day schedule and the rail of filters.
import { stepIn, railItems, RAIL_SETTINGS, RAIL_GUIDE, RAIL_RADIO } from '../filters.js';
import { openRadio } from './radio.js';
import { timer, clamp, switchTo, closePanel, recomputeLists, openGrid, PANEL_IDLE_MS } from './common.js';

export function onChannelsKey(s, key, fx) {
  fx.push(timer('panel', PANEL_IDLE_MS));
  switch (key) {
    case 'up':
      s.cursorId = stepIn(s.channelIds, s.catalog, s.cursorId, -1);
      break;
    case 'down':
      s.cursorId = stepIn(s.channelIds, s.catalog, s.cursorId, 1);
      break;
    case 'ok':
      switchTo(s, s.cursorId, fx);
      break;
    case 'okLong':
      if (s.cursorId !== null) fx.push({ type: 'toggleFavorite', id: s.cursorId });
      break;
    case 'right':
      if (s.cursorId === null) break;
      s.overlay = 'schedule';
      s.scheduleIndex = 0;
      s.scheduleLength = 0;
      fx.push({ type: 'loadSchedule', id: s.cursorId });
      break;
    case 'left':
      openRail(s);
      break;
    case 'back':
      closePanel(s);
      break;
    default:
      break;
  }
}

export function onScheduleKey(s, key, fx) {
  fx.push(timer('panel', PANEL_IDLE_MS));
  const last = Math.max(0, s.scheduleLength - 1);
  switch (key) {
    case 'up':
      s.scheduleIndex = clamp(s.scheduleIndex - 1, 0, last);
      break;
    case 'down':
      s.scheduleIndex = clamp(s.scheduleIndex + 1, 0, last);
      break;
    case 'ok':
      switchTo(s, s.cursorId, fx);
      break;
    case 'left':
    case 'back':
      s.overlay = 'channels';
      break;
    default:
      break;
  }
}

// The rail starts on the filter in effect; railFrom remembers it for Back and for Ustawienia.
function openRail(s) {
  s.railFrom = s.filter;
  s.filter = s.activeFilter;
  s.overlay = 'rail';
  recomputeLists(s);
  s.railIndex = Math.max(0, railItems(s.catalog, s).findIndex((i) => i.key === s.filter));
}

export function onRailKey(s, key, fx) {
  fx.push(timer('panel', PANEL_IDLE_MS));
  const items = railItems(s.catalog, s);
  s.railIndex = clamp(s.railIndex, 0, items.length - 1);
  const item = items[s.railIndex];
  switch (key) {
    case 'up':
    case 'down': {
      s.railIndex = clamp(s.railIndex + (key === 'down' ? 1 : -1), 0, items.length - 1);
      const next = items[s.railIndex];
      // A preview: the list shows the filter at once; Przewodnik, Radio and Ustawienia show the list as it was.
      const toSettings = next.key === RAIL_SETTINGS || next.key === RAIL_GUIDE || next.key === RAIL_RADIO;
      s.filter = toSettings ? s.railFrom : next.key;
      recomputeLists(s, !toSettings);
      break;
    }
    case 'ok':
      if (item.key === RAIL_GUIDE) {
        s.filter = s.railFrom;
        recomputeLists(s);
        openGrid(s, fx);
        break;
      }
      if (item.key === RAIL_RADIO) {
        s.filter = s.railFrom;
        recomputeLists(s);
        openRadio(s, fx);
        break;
      }
      if (item.key === RAIL_SETTINGS) {
        s.filter = s.railFrom;
        s.overlay = 'settings';
        s.menuIndex = 0;
        recomputeLists(s);
        break;
      }
      leaveRail(s, fx);
      break;
    case 'right':
      leaveRail(s, fx);
      break;
    case 'back':
      closePanel(s);
      break;
    default:
      break;
  }
}

// Commits the previewed filter and returns to the list; a filter without channels keeps the rail open.
function leaveRail(s, fx) {
  if (!s.channelIds.length) return;
  if (s.filter !== s.railFrom) fx.push({ type: 'savePrefs' });
  s.railFrom = s.filter;
  s.overlay = 'channels';
  recomputeLists(s);
  s.cursorId = s.channelIds.includes(s.currentId) ? s.currentId : s.channelIds[0];
}
