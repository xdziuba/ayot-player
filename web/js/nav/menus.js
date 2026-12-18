// Keys of the options window, the settings, the "Informacje" screen, the logout question and the profile picker.
import { railItems, RAIL_SETTINGS } from '../filters.js';
import { QUALITIES } from '../prefs.js';
import { canSwitchProfile } from '../profiles.js';
import { cycleSleep } from './sleep.js';
import { timer, clamp, commitZap, goPrevious, recomputeLists, PANEL_IDLE_MS } from './common.js';

// Rows of the options window: the previous channel (when there is one), audio (two tracks or more), subtitles (any),
// favourite, sleep timer, the live programme from its start (main.js checks that the archive has it).
export function optionsRows(s) {
  return [
    s.previousId !== null && s.catalog.some((c) => c.id === s.previousId) ? 'previous' : null,
    s.audio.langs.length >= 2 ? 'audio' : null,
    s.subtitles.langs.length >= 1 ? 'subtitles' : null,
    s.currentId !== null ? 'favorite' : null,
    'sleep',
    s.currentId !== null && !s.archive ? 'startOver' : null,
  ].filter(Boolean);
}

// Rows of the settings: the profile only with two profiles or more, autostart only where the shell supports it.
export function settingsRows(s) {
  return [
    s.profiles.length >= 2 ? 'profile' : null,
    'quality',
    'start',
    'homeOnly',
    s.autostart.supported ? 'autostart' : null,
    'about',
    'updates',
    'logout',
  ].filter(Boolean);
}

export function openOptions(s, fx) {
  commitZap(s, fx);
  s.overlay = 'options';
  s.menuIndex = 0;
  s.banner = false;
  fx.push(timer('panel', PANEL_IDLE_MS));
}

const rowAt = (rows, index) => rows[clamp(index, 0, Math.max(0, rows.length - 1))];
const step = (s, key, length) => {
  s.menuIndex = clamp(s.menuIndex + (key === 'down' ? 1 : -1), 0, Math.max(0, length - 1));
};

export function onOptionsKey(s, key, fx) {
  fx.push(timer('panel', PANEL_IDLE_MS));
  const rows = optionsRows(s);
  const row = rowAt(rows, s.menuIndex);
  switch (key) {
    case 'up':
    case 'down':
      step(s, key, rows.length);
      break;
    case 'back':
      s.overlay = null;
      break;
    case 'left':
    case 'right':
      if (row === 'audio') fx.push({ type: 'cycleAudio', dir: key === 'left' ? -1 : 1 });
      if (row === 'subtitles') fx.push({ type: 'cycleText', dir: key === 'left' ? -1 : 1 });
      if (row === 'sleep') cycleSleep(s, key === 'left' ? -1 : 1, fx);
      break;
    case 'ok':
      if (row === 'previous') {
        goPrevious(s, fx);
      } else if (row === 'audio') {
        fx.push({ type: 'cycleAudio', dir: 1 });
      } else if (row === 'subtitles') {
        fx.push({ type: 'cycleText', dir: 1 });
      } else if (row === 'sleep') {
        cycleSleep(s, 1, fx);
      } else if (row === 'favorite') {
        fx.push({ type: 'toggleFavorite', id: s.currentId });
        s.overlay = null;
      } else if (row === 'startOver') {
        fx.push({ type: 'startOver', id: s.currentId });
        s.overlay = null;
      }
      break;
    default:
      break;
  }
}

export function onSettingsKey(s, key, fx) {
  const rows = settingsRows(s);
  const row = rowAt(rows, s.menuIndex);
  if (key === 'up' || key === 'down') {
    step(s, key, rows.length);
    return;
  }
  if (key === 'back') {
    backToRail(s, fx);
    return;
  }
  if (key !== 'ok' && key !== 'left' && key !== 'right') return;
  const dir = key === 'left' ? -1 : 1;
  switch (row) {
    case 'profile':
      if (key === 'ok' && canSwitchProfile(s.profiles, s.profileId)) {
        s.overlay = 'profiles';
        s.menuIndex = Math.max(0, s.profiles.findIndex((p) => p.id === s.profileId));
      }
      break;
    case 'quality': {
      const i = QUALITIES.indexOf(s.quality);
      s.quality = QUALITIES[(i + dir + QUALITIES.length) % QUALITIES.length];
      fx.push({ type: 'savePrefs' }, { type: 'quality' });
      break;
    }
    case 'start':
      s.startChannel = s.startChannel === 'last' && s.currentId !== null ? s.currentId : 'last';
      fx.push({ type: 'savePrefs' });
      break;
    case 'homeOnly':
      s.hideHomeOnly = !s.hideHomeOnly;
      recomputeLists(s);
      fx.push({ type: 'savePrefs' });
      break;
    case 'autostart':
      s.autostart = { ...s.autostart, on: !s.autostart.on };
      fx.push({ type: 'autostart', on: s.autostart.on });
      break;
    case 'about':
      if (key !== 'left') {
        s.overlay = 'about';
        fx.push({ type: 'loadAbout' });
      }
      break;
    case 'updates':
      if (key !== 'left') fx.push({ type: 'checkUpdates' });
      break;
    case 'logout':
      if (key !== 'left') s.overlay = 'logout';
      break;
    default:
      break;
  }
}

// Back from the settings: the rail, on its Ustawienia entry.
function backToRail(s, fx) {
  s.overlay = 'rail';
  recomputeLists(s, false);
  s.railIndex = railItems(s.catalog, s).findIndex((i) => i.key === RAIL_SETTINGS);
  fx.push(timer('panel', PANEL_IDLE_MS));
}

export function onAboutKey(s, key) {
  if (key === 'back' || key === 'left' || key === 'ok') s.overlay = 'settings';
}

export function onLogoutKey(s, key, fx) {
  if (key === 'ok') fx.push({ type: 'logout' });
  else if (key === 'back' || key === 'left') s.overlay = 'settings';
}

export function onProfilesKey(s, key, fx) {
  const last = Math.max(0, s.profiles.length - 1);
  switch (key) {
    case 'up':
    case 'left':
      s.menuIndex = clamp(s.menuIndex - 1, 0, last);
      break;
    case 'down':
    case 'right':
      s.menuIndex = clamp(s.menuIndex + 1, 0, last);
      break;
    case 'ok': {
      const p = s.profiles[s.menuIndex];
      if (!p) break;
      if (p.id === s.profileId && !s.mustPickProfile) s.overlay = 'settings';
      else fx.push({ type: 'selectProfile', id: p.id });
      break;
    }
    case 'back':
      if (!s.mustPickProfile) s.overlay = 'settings'; // a required pick: Back arms exit instead (nav.js)
      break;
    default:
      break;
  }
}
