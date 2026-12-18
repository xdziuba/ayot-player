// Screen/overlay state machine. Pure: returns the next state plus effects for main.js to run.
// Key handling per view: nav/watch.js (watch screen), nav/panel.js (list, schedule, rail), nav/menus.js (the rest).
import { catalogEntry, FILTER_ALL } from './filters.js';
import { clamp, showBanner, recomputeLists, armExit, closePanel, setCurrent, PANEL_OVERLAYS, NO_AUDIO } from './nav/common.js';
import { onWatchKey, onWatchTimer } from './nav/watch.js';
import { onChannelsKey, onScheduleKey, onRailKey } from './nav/panel.js';
import { optionsRows, onOptionsKey, onSettingsKey, onAboutKey, onLogoutKey, onProfilesKey } from './nav/menus.js';
import { offerUpdate, onUpdateKey, onUpdateProgress, onUpdateResult } from './nav/update.js';
import { onSleepTimer, onSleepKey } from './nav/sleep.js';
import { startArchive, leaveArchive } from './nav/archive.js';
import { onRadioListKey } from './nav/radio.js';

export { BANNER_MS, PANEL_IDLE_MS, EXIT_WINDOW_MS, EXIT_HINT } from './nav/common.js';
export { ZAP_DELAY_MS, DIGITS_MS, MAX_DIGITS } from './nav/watch.js';

const KEY_MAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'ok', Escape: 'back',
};

export function keyFromEvent(e) {
  if (/^[0-9]$/.test(e.key)) return e.key;
  return KEY_MAP[e.key] || null;
}

export function initialState() {
  return {
    screen: 'login', // 'login' | 'watch'
    overlay: null, // null | 'channels' | 'schedule' | 'rail' | 'options' | 'settings' | 'about' | 'logout' | 'profiles' | 'update' | 'sleep' | 'grid' | 'radio'
    catalog: [], // [{ id, lcn, homeOnly, categories }] of every playable channel, in number order
    favorites: [], // favourite channel ids of the profile
    filter: FILTER_ALL, // the chosen filter: 'all' | 'fav' | 'cat:<id>'
    activeFilter: FILTER_ALL, // the filter in effect (an empty chosen filter acts as 'all')
    hideHomeOnly: false,
    channelIds: [], // the list in effect, in number order
    currentId: null,
    pendingId: null,
    cursorId: null,
    previousId: null,
    scheduleIndex: 0,
    scheduleLength: 0,
    banner: false,
    details: false,
    exitArmed: false,
    digits: '', // a channel number being typed
    railIndex: 0,
    railFrom: FILTER_ALL, // the filter in effect when the rail opened
    menuIndex: 0, // cursor of the options window, the settings and the profile picker
    quality: 'auto',
    startChannel: 'last',
    profiles: [], // [{ id, name, isKid, order }]
    profileId: null,
    mustPickProfile: false,
    audio: NO_AUDIO, // audio tracks of the playing channel
    subtitles: NO_AUDIO, // its subtitle languages; current '' = off
    autostart: { supported: false, on: false },
    sleepMinutes: 0, // the sleep timer, 0 = off; not kept between runs
    update: null, // { version, notes, url, size, phase: 'offer' | 'download' | 'error', button, scroll, percent }
    archive: null, // { channelId, id, title, start, end }: the programme playing from the archive instead of live
    archivePaused: false,
    radio: null, // id of the radio station playing instead of the TV
    radioStations: null, // [{ id, title, group }] once loaded
    radioIndex: 0, // cursor of the station list
    radioFavorites: [], // favourite station ids (device settings)
  };
}

function applyPrefs(s, p) {
  if (typeof p.filter === 'string') s.filter = p.filter;
  if (typeof p.hideHomeOnly === 'boolean') s.hideHomeOnly = p.hideHomeOnly;
  if (typeof p.quality === 'string') s.quality = p.quality;
  if (typeof p.startChannel === 'string') s.startChannel = p.startChannel;
  if (Array.isArray(p.radioFavorites)) s.radioFavorites = p.radioFavorites.map(String);
}

export function reduce(state, event) {
  const s = { ...state };
  const fx = [];
  switch (event.type) {
    case 'loggedIn':
      s.screen = 'watch';
      break;
    case 'logout':
      Object.assign(s, {
        screen: 'login', overlay: null, banner: false, details: false, exitArmed: false, digits: '',
        currentId: null, pendingId: null, previousId: null, cursorId: null,
        favorites: [], profiles: [], profileId: null, mustPickProfile: false, audio: NO_AUDIO, subtitles: NO_AUDIO, update: null, sleepMinutes: 0,
        archive: null, archivePaused: false, radio: null, radioStations: null,
      });
      recomputeLists(s);
      break;
    case 'channels':
      s.catalog = (event.channels || []).map(catalogEntry);
      recomputeLists(s);
      break;
    case 'favorites':
      s.favorites = (event.ids || []).map(String);
      recomputeLists(s);
      break;
    case 'prefs':
      applyPrefs(s, event.prefs || {});
      recomputeLists(s);
      break;
    case 'profiles':
      s.profiles = event.profiles || [];
      s.profileId = event.currentId == null ? null : String(event.currentId);
      if (event.pick) {
        s.mustPickProfile = true;
        s.overlay = 'profiles';
        s.menuIndex = 0;
      }
      break;
    case 'profile':
      Object.assign(s, {
        profileId: String(event.id), mustPickProfile: false, overlay: null,
        currentId: null, pendingId: null, previousId: null, cursorId: null, audio: NO_AUDIO, subtitles: NO_AUDIO,
        archive: null, archivePaused: false, radio: null,
      });
      break;
    case 'audioTracks':
    case 'textTracks': {
      const row = s.overlay === 'options' ? optionsRows(s)[s.menuIndex] : null;
      s[event.type === 'audioTracks' ? 'audio' : 'subtitles'] = { langs: (event.langs || []).map(String), current: String(event.current || '') };
      if (row) s.menuIndex = Math.max(0, optionsRows(s).indexOf(row));
      break;
    }
    case 'autostart':
      s.autostart = { supported: Boolean(event.supported), on: Boolean(event.on) };
      break;
    case 'start':
      s.currentId = String(event.id);
      s.pendingId = null;
      s.archive = null;
      s.archivePaused = false;
      s.radio = null;
      s.audio = NO_AUDIO;
      s.subtitles = NO_AUDIO;
      fx.push({ type: 'play', id: s.currentId });
      showBanner(s, fx, false);
      break;
    case 'scheduleReady':
      s.scheduleLength = event.length;
      s.scheduleIndex = clamp(event.nowIndex || 0, 0, Math.max(0, event.length - 1));
      break;
    case 'gridPlay':
      if (s.overlay !== 'grid') break;
      s.overlay = null;
      setCurrent(s, String(event.id), fx);
      showBanner(s, fx, false);
      break;
    case 'archiveStart':
      if (s.screen === 'watch' && event.programme) startArchive(s, event, fx);
      break;
    case 'radioStations':
      s.radioStations = (event.stations || []).map((st) => ({ id: String(st.id), title: String(st.title || ''), group: String(st.group || '') }));
      s.radioIndex = clamp(s.radioIndex, 0, Math.max(0, s.radioStations.length - 1));
      break;
    case 'archiveEnded':
      leaveArchive(s, fx);
      break;
    case 'archivePaused':
      s.archivePaused = Boolean(event.paused) && Boolean(s.archive);
      if (s.archive) showBanner(s, fx, false);
      break;
    case 'updateFound':
      offerUpdate(s, event.release);
      break;
    case 'updateProgress':
      onUpdateProgress(s, event.percent);
      break;
    case 'updateResult':
      onUpdateResult(s, event.result);
      break;
    case 'timer':
      onTimer(s, event.name, fx);
      break;
    case 'key':
      onKey(s, event.key, fx);
      break;
    default:
      break;
  }
  return { state: s, effects: fx };
}

function onTimer(s, name, fx) {
  if (name === 'panel') {
    if (PANEL_OVERLAYS.has(s.overlay)) closePanel(s);
    return;
  }
  if (name === 'exit') {
    s.exitArmed = false;
    return;
  }
  if (name === 'sleep' || name === 'sleepExit') {
    onSleepTimer(s, name, fx);
    return;
  }
  onWatchTimer(s, name, fx);
}

function onKey(s, key, fx) {
  // A slow press is still a press: only the watch screen (no digits typed) and the channel list give a held OK its own meaning.
  if (key === 'okLong' && (s.digits || (s.overlay && s.overlay !== 'channels' && s.overlay !== 'radio'))) key = 'ok';
  // Back leaves the app (pressed twice) from the watch screen and from a profile pick that cannot be skipped.
  const exitable = !s.digits && (!s.overlay || (s.overlay === 'profiles' && s.mustPickProfile)) && !((s.archive || s.radio) && !s.overlay);
  if (key === 'back' && exitable) {
    armExit(s, fx);
    return;
  }
  if (s.screen !== 'watch') return;
  s.exitArmed = false;
  switch (s.overlay) {
    case 'channels':
      onChannelsKey(s, key, fx);
      break;
    case 'schedule':
      onScheduleKey(s, key, fx);
      break;
    case 'rail':
      onRailKey(s, key, fx);
      break;
    case 'options':
      onOptionsKey(s, key, fx);
      break;
    case 'settings':
      onSettingsKey(s, key, fx);
      break;
    case 'about':
      onAboutKey(s, key);
      break;
    case 'logout':
      onLogoutKey(s, key, fx);
      break;
    case 'profiles':
      onProfilesKey(s, key, fx);
      break;
    case 'update':
      onUpdateKey(s, key, fx);
      break;
    case 'sleep':
      onSleepKey(s, fx);
      break;
    case 'radio':
      onRadioListKey(s, key, fx);
      break;
    case 'grid':
      if (key === 'back') s.overlay = null;
      else fx.push({ type: 'gridKey', key });
      break;
    default:
      onWatchKey(s, key, fx);
      break;
  }
}
