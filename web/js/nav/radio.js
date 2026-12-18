// Radio: the station list (overlay 'radio') and the keys while a station plays instead of the TV.
import { clamp, timer, PANEL_IDLE_MS, openGrid } from './common.js';

export const RADIO_FAVORITES = 'Ulubione';

// The station list as shown: the favourites first (in the order they were added), then every group.
export function radioList(s) {
  if (!s.radioStations) return [];
  const byId = new Map(s.radioStations.map((st) => [st.id, st]));
  const favs = s.radioFavorites.filter((id) => byId.has(id)).map((id) => ({ ...byId.get(id), group: RADIO_FAVORITES }));
  return favs.concat(s.radioStations);
}

export function openRadio(s, fx) {
  s.overlay = 'radio';
  s.banner = false;
  const list = radioList(s);
  s.radioIndex = Math.max(0, list.findIndex((st) => st.id === s.radio));
  if (!s.radioStations) fx.push({ type: 'loadRadio' });
  fx.push(timer('panel', PANEL_IDLE_MS));
}

function playStation(s, id, fx) {
  s.radio = id;
  s.archive = null;
  s.archivePaused = false;
  s.overlay = null;
  s.banner = false;
  s.pendingId = null;
  fx.push({ type: 'playRadio', id });
}

export function onRadioListKey(s, key, fx) {
  fx.push(timer('panel', PANEL_IDLE_MS));
  const list = radioList(s);
  switch (key) {
    case 'up':
    case 'down':
      s.radioIndex = clamp(s.radioIndex + (key === 'down' ? 1 : -1), 0, Math.max(0, list.length - 1));
      break;
    case 'ok':
      if (list[s.radioIndex]) playStation(s, list[s.radioIndex].id, fx);
      break;
    case 'okLong': {
      const st = list[s.radioIndex];
      if (!st) break;
      const was = s.radioFavorites.includes(st.id);
      s.radioFavorites = was ? s.radioFavorites.filter((id) => id !== st.id) : s.radioFavorites.concat(st.id);
      // The cursor stays on the station, in its own group (the favourites above it changed).
      const after = radioList(s);
      s.radioIndex = after.length - s.radioStations.length + s.radioStations.findIndex((x) => x.id === st.id);
      fx.push({ type: 'savePrefs' }, { type: 'toast', text: was ? 'Usunięto z ulubionych' : 'Dodano do ulubionych' });
      break;
    }
    case 'back':
      s.overlay = null;
      break;
    default:
      break;
  }
}

// Every key while a station plays (no overlay): Up/Down the next station, OK the list, Back the TV, GUIDE the grid.
export function onRadioKey(s, key, fx) {
  const list = radioList(s);
  const i = list.findIndex((st) => st.id === s.radio);
  switch (key) {
    case 'up':
    case 'down':
      if (list.length > 1) playStation(s, list[(i + (key === 'down' ? 1 : -1) + list.length) % list.length].id, fx);
      break;
    case 'ok':
    case 'menu':
    case 'okLong':
      openRadio(s, fx);
      break;
    case 'back':
      s.radio = null;
      fx.push({ type: 'play', id: s.currentId });
      break;
    case 'guide':
      openGrid(s, fx);
      break;
    default:
      break;
  }
}
