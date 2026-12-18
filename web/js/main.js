// Wires the pure modules to the DOM, timers, Shaka and the Android shell.
import { createStore } from './storage.js';
import { createApi, AuthError, ApiError } from './api.js';
import { playableChannels, startChannel } from './channels.js';
import { parseEpg, mergeEpg, pruneEpg, daySchedule, nowNext } from './epg.js';
import { archiveSource, archiveProductId, inArchive, ARCHIVE_MS } from './archive.js';
import { parseStations, listOf, RADIO_ROW } from './radio.js';
import { homeChannels, watchNextEntry, launchAction } from './home.js';
import { initialState, reduce } from './nav.js';
import { optionsRows, settingsRows } from './nav/menus.js';
import { listenKeys } from './keys.js';
import { createPlayer } from './player.js';
import { classifyError, recoveryAction, OFFLINE_MESSAGE, PLAY_FAILED_MESSAGE, NETWORK_RETRY_MS } from './recovery.js';
import { readPrefs, startChannelId } from './prefs.js';
import { createFavorites } from './favorites.js';
import { normalizeProfiles, chooseProfile } from './profiles.js';
import { railItems, visible } from './filters.js';
import { audioLabel, subtitlesLabel, nextLanguage } from './audio.js';
import { aboutLines, errorSummary, deviceFacts } from './diagnostics.js';
import { renderView } from './ui/render.js';
import { showLoading } from './ui/loading.js';
import { mountLogin, LOGIN_BLOCKED, WRONG_LOGIN } from './ui/login.js';
import { createPhoneLogin } from './phoneLogin.js';
import { showToast } from './ui/toast.js';
import { createUpdateChecker } from './updates.js';
import { openGrid, gridKey } from './grid.js';

const HOUR_S = 3600;
const EPG_REFRESH_MS = 30 * 60 * 1000;
const EPG_RETRY_MAX_MS = 5 * 60 * 1000;
const CLOCK_MS = 60 * 1000;
const ARCHIVE_CLOCK_MS = 1000;
const NOT_IN_ARCHIVE = 'Tej audycji nie ma w archiwum';
const RADIO_FAILED = 'Nie udało się włączyć stacji';
const RADIO_LIST_FAILED = 'Nie udało się pobrać listy stacji';
const RADIO_PAGE = 50;
const RADIO_MAX_PAGES = 10;
const WATCHDOG_MS = 5000;
const STALL_MS = 20_000;
const CHANNELS_RETRY_MAX_AGE_MS = 60_000;
const CHANNELS_RESUME_MAX_AGE_MS = 3_600_000;
const DAY_PREFETCH_DELAY_MS = 10_000;
const FAVORITES_FAILED = 'Nie udało się zapisać ulubionych';
const AUDIO_FAILED = 'Nie udało się zmienić ścieżki dźwięku';
const SUBTITLES_FAILED = 'Nie udało się zmienić napisów';
const UPDATE_CHECK_FAILED = 'Nie udało się sprawdzić aktualizacji';

function midnightS() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}
const dayKey = (channelId, fromS) => `${channelId}@${fromS}`;

const el = (id) => document.getElementById(id);
const video = el('video');
const els = Object.fromEntries(
  ['login', 'banner', 'status', 'panel', 'schedule', 'rail', 'options', 'grid', 'menu', 'digits', 'radio'].map((id) => [id, el(id)]),
);
// The service's hosts and client header live in web/provider.json, served from the page's own origin.
const provider = await (await fetch('provider.json')).json();
const store = createStore(localStorage);
const api = createApi({ fetch: (url, init) => fetch(url, init), store, apiBase: provider.apiBase, platform: provider.platform });
const appVersion = window.TvShell && window.TvShell.appVersion ? String(window.TvShell.appVersion()) : '';
const updates = createUpdateChecker({
  fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout ? AbortSignal.timeout(15_000) : undefined }),
  currentVersion: appVersion,
  onFound: (release) => dispatch({ type: 'updateFound', release }),
});
const player = createPlayer({ shaka: window.shaka, video, api, onError: onPlaybackError, onLoadStart });
const favorites = createFavorites({
  api,
  store,
  onChange: (ids) => dispatch({ type: 'favorites', ids }),
  onError: (err) => (err instanceof AuthError ? onAuthLost() : showToast(el('toast'), FAVORITES_FAILED)),
});

let state = initialState();
let prefs = readPrefs(store.prefs);
let channels = [];
let byId = new Map();
// Durations use the monotonic performance.now(); Date.now() only for wall-clock times (EPG, midnight).
let channelsAt = -Infinity; // when the list was last fetched; the cached copy from the last run does not count
let channelsFetch = null; // the one GET channels in flight
const epg = new Map();
const daysLoaded = new Set();
let dayFetch = null; // { fromS, promise } of the full-day EPG request for that local day
let dayPrefetchSession = -1;
let scheduleItems = null;
let about = null; // lines of the "Informacje" screen; null while they load
const timers = new Map();
let watching = false;
let paused = false;
let resuming = false; // onResume is waiting for a fresh channel list
let session = 0;
let epgOkAt = -Infinity;
let epgRetry = null;
let epgRetryMs = NETWORK_RETRY_MS;

// Playback. playToken names the newest playChannel; work started under an older token is stale.
let playToken = 0;
let loadingNow = false;
let currentAttempt = 0;
let recovering = false; // a retry is being prepared or waits in recoverTimer
let recoverTimer = null;
let failure = null; // { id, message }: the channel could not be started
let lastPlaybackError = ''; // summary of the last playback failure, for "Informacje"
let lastError = null; // last severity-1 Shaka error seen under errorToken
let errorToken = 0;
let loadStartToken = 0; // token whose load() has begun: from then on the video and Shaka's events are its own
let loadError = null; // { token, detail }: a severity-2 Shaka error seen while that token's load() ran
let loadedToken = 0; // token whose player.play() resolved true, for channel loadedId
let loadedId = null;
let playingToken = 0; // token current at the last 'playing' event of its own stream
let lastProgressAt = 0;
let lastTime = -Infinity;

let loggingIn = false; // one login at a time, from the remote form or from a phone
const loginFailure = (kind, message) => Object.assign(new Error(message), { kind });

// Checks the account and reads its profiles. Throws an Error whose message the form shows and whose
// kind ('busy' | 'wrong' | 'blocked' | 'offline') the phone gets.
async function authenticate(user, password) {
  if (loggingIn) throw loginFailure('busy', 'Trwa logowanie z telefonu…');
  loggingIn = true;
  try {
    await api.login(user, password);
    const profiles = normalizeProfiles(await api.profiles());
    if (!profiles.length) throw new ApiError(0, 'no profiles');
    return profiles;
  } catch (err) {
    if (err instanceof AuthError) throw /bruteforce/i.test(err.reason) ? loginFailure('blocked', LOGIN_BLOCKED) : loginFailure('wrong', WRONG_LOGIN);
    throw loginFailure('offline', OFFLINE_MESSAGE);
  } finally {
    loggingIn = false;
  }
}

const login = mountLogin(el('login'), async (user, password) => {
  const profiles = await authenticate(user, password);
  hideLogin();
  await startWatching(profiles);
});

const phoneLogin = createPhoneLogin({
  shell: window.TvShell,
  nacl: window.nacl,
  isBusy: () => loggingIn,
  async submit(user, password) {
    try {
      const profiles = await authenticate(user, password);
      hideLogin();
      startWatching(profiles).catch((err) => { showToast(el('toast'), OFFLINE_MESSAGE); throw err; }); // the phone hears 'ok' at once
      return 'ok';
    } catch (err) {
      return err.kind || 'offline';
    }
  },
  onChange: (view) => login.setPhone(view),
});

function showLogin(message) {
  login.show(message);
  phoneLogin.start();
}

function hideLogin() {
  login.hide();
  phoneLogin.stop({ graceful: true }); // the phone can still read the result for a while
}

let grid = null; // the Przewodnik's cursor and window (grid.js), while it is open
let archiveResume = null; // { id, pos }: where an archived programme stopped when its stream failed
const radioAudio = new Audio();
let radioById = new Map(); // station id → { id, title, group, logo, uri }
let radioFetch = null;
const pastDays = new Map();
const pastLoading = new Set(); // days whose programme is on its way
const shell = window.TvShell && window.TvShell.homeChannels ? window.TvShell : null; // the launcher's home screen
let homeSent = null; // the favourites row as last sent
let watchedArchive = null; // { archive, pos, duration } of the archived programme playing, for "watch next"
const WATCH_NEXT_MIN_S = 30; // a programme left this early, or this close to its end, is not "watch next" // local midnight (s) → its EPG request, for the days before today in the Przewodnik

// What each effect of the reducer does here.
const EFFECTS = {
  play: (fx) => playChannel(fx.id),
  timer(fx) {
    clearTimeout(timers.get(fx.name));
    timers.set(fx.name, setTimeout(() => dispatch({ type: 'timer', name: fx.name }), fx.ms));
  },
  toast: (fx) => showToast(el('toast'), fx.text, fx.ms),
  exit() {
    player.stop();
    if (window.TvShell) window.TvShell.exit();
  },
  loadSchedule: (fx) => loadSchedule(fx.id),
  // The settings live in the navigation state; tv:prefs keeps them, and the audio choices, between runs.
  savePrefs() {
    const { filter, hideHomeOnly, quality, startChannel, radioFavorites } = state;
    prefs = { ...prefs, filter, hideHomeOnly, quality, startChannel, radioFavorites };
    store.prefs = prefs;
  },
  quality: () => player.setQuality(state.quality),
  toggleFavorite(fx) {
    const now = favorites.toggle(fx.id);
    if (now !== undefined) showToast(el('toast'), now ? 'Dodano do ulubionych' : 'Usunięto z ulubionych');
  },
  cycleAudio: (fx) => cycleAudio(fx.dir),
  cycleText: (fx) => cycleText(fx.dir),
  openGrid() {
    grid = openGrid({ channelIds: state.channelIds, currentId: state.currentId, nowMs: Date.now() });
  },
  gridKey(fx) {
    const r = gridKey(grid, fx.key, { channelIds: state.channelIds, epg, nowMs: Date.now() });
    grid = r.grid;
    loadPastDay(grid.from);
    if (r.play) dispatch({ type: 'gridPlay', id: r.play });
    if (r.archive) dispatch({ type: 'archiveStart', id: state.channelIds[grid.row], programme: r.archive });
  },
  archivePause: () => dispatch({ type: 'archivePaused', paused: player.togglePause() }),
  archiveSeek(fx) {
    player.seekBy(fx.seconds);
    render();
  },
  loadRadio: () => loadRadio(),
  playRadio: (fx) => playRadio(fx.id),
  startOver(fx) {
    const nowMs = Date.now();
    const { now } = nowNext(epg.get(String(fx.id)), nowMs);
    if (inArchive(now, nowMs)) dispatch({ type: 'archiveStart', id: fx.id, programme: now });
    else showToast(el('toast'), NOT_IN_ARCHIVE);
  },
  loadAbout: () => loadAbout(),
  checkUpdates: () => checkUpdatesNow(),
  installUpdate(fx) {
    if (window.TvShell && window.TvShell.installUpdate) window.TvShell.installUpdate(fx.url, fx.size);
    else dispatch({ type: 'updateResult', result: 'error' });
  },
  logout: () => logout(),
  selectProfile: (fx) => switchProfile(fx.id),
};

// Ustawienia → Sprawdź aktualizacje.
async function checkUpdatesNow() {
  try {
    const release = await updates.checkNow();
    if (!watching) return;
    if (release) dispatch({ type: 'updateFound', release });
    else showToast(el('toast'), `Masz najnowszą wersję${appVersion ? ` (${appVersion})` : ''}`);
  } catch {
    showToast(el('toast'), UPDATE_CHECK_FAILED);
  }
}

function dispatch(event) {
  const result = reduce(state, event);
  state = result.state;
  for (const fx of result.effects) if (EFFECTS[fx.type]) EFFECTS[fx.type](fx);
  render();
}

// Subtitles off → each language of the channel → off; the choice holds for every channel that has it.
function cycleText(dir) {
  const langs = player.textLanguages();
  if (!langs.length) return;
  const lang = nextLanguage(['', ...langs], player.currentText(), dir);
  try {
    player.selectText(lang);
  } catch {
    showToast(el('toast'), SUBTITLES_FAILED);
    return;
  }
  prefs = { ...prefs, subtitles: lang };
  store.prefs = prefs;
  dispatch({ type: 'textTracks', langs, current: lang });
  showToast(el('toast'), `Napisy: ${subtitlesLabel(lang)}`);
}

// The next (dir 1) or previous (dir -1) audio language of the playing channel, remembered for that channel.
function cycleAudio(dir) {
  const langs = player.audioLanguages();
  if (langs.length < 2) return;
  const lang = nextLanguage(langs, player.currentAudio(), dir);
  try {
    player.selectAudio(lang);
  } catch {
    showToast(el('toast'), AUDIO_FAILED);
    return;
  }
  if (state.currentId !== null) {
    prefs = { ...prefs, audio: { ...prefs.audio, [state.currentId]: lang } };
    store.prefs = prefs;
  }
  dispatch({ type: 'audioTracks', langs, current: lang });
  showToast(el('toast'), `Dźwięk: ${audioLabel(lang)}`);
}

async function loadAbout() {
  about = null;
  render();
  const device = await deviceFacts(window);
  if (state.overlay !== 'about') return;
  const channelCount = { visible: visible(state.catalog, state.hideHomeOnly).length, total: state.catalog.length };
  about = aboutLines({ ...device, channels: channelCount, lastError: lastPlaybackError });
  render();
}

// The pages of a catalogue list, RADIO_PAGE at a time.
async function allPages(fetchPage) {
  const out = [];
  for (let page = 0; page < RADIO_MAX_PAGES; page++) {
    const list = listOf(await fetchPage(page * RADIO_PAGE, RADIO_PAGE));
    out.push(...list);
    if (list.length < RADIO_PAGE) break;
  }
  return out;
}

function loadRadio() {
  if (radioFetch) return;
  const mine = session;
  radioFetch = (async () => {
    const rows = await allPages((start, count) => api.vodRows(RADIO_ROW, start, count));
    const groups = [];
    for (const row of rows) groups.push({ title: row.title, items: await allPages((start, count) => api.vodItems(String(row.id), start, count)) });
    return parseStations(groups);
  })();
  radioFetch.then((stations) => {
    if (mine !== session) return;
    radioById = new Map(stations.map((st) => [st.id, st]));
    dispatch({ type: 'radioStations', stations });
  }, (err) => {
    radioFetch = null;
    if (mine !== session) return;
    if (err instanceof AuthError) onAuthLost();
    else showToast(el('toast'), RADIO_LIST_FAILED);
  });
}

function stopRadio() {
  if (!radioAudio.src) return;
  radioAudio.pause();
  radioAudio.removeAttribute('src');
  radioAudio.load();
}

function playRadio(id) {
  const station = radioById.get(String(id));
  if (!station || paused) return;
  stopPlayback(); // the TV picture stops while a station plays
  failure = null;
  radioAudio.src = station.uri;
  radioAudio.play()?.catch?.(() => {}); // a failure arrives as the 'error' event
  render();
}

radioAudio.addEventListener('error', () => {
  if (radioAudio.getAttribute('src') && state.radio) showToast(el('toast'), RADIO_FAILED);
});

async function playChannel(id, attempt = 0) {
  if (paused) return; // resume plays state.currentId
  stopRadio();
  const channel = byId.get(String(id));
  if (!channel) return;
  const token = ++playToken;
  clearTimeout(recoverTimer);
  recoverTimer = null;
  recovering = false;
  currentAttempt = attempt;
  lastError = null;
  loadError = null;
  lastProgressAt = performance.now();
  lastTime = -Infinity;
  if (failure) {
    failure = null;
    render();
  }
  const hideLoading = showLoading(el('loading'), () => token === playToken);
  loadingNow = true;
  const archive = state.archive && state.archive.channelId === channel.id ? state.archive : null;
  let started;
  try {
    let source = channel;
    let startTime;
    if (archive) {
      const playback = await api.playback(archiveProductId(archive), 'cutv');
      if (token !== playToken) {
        hideLoading();
        return;
      }
      source = archiveSource(channel, playback);
      // From the start (a programme still on air streams as live, which would start at its live edge) or where it stopped.
      startTime = archiveResume && archiveResume.id === archive.id ? archiveResume.pos : 0;
    }
    started = await player.play(source, { audio: prefs.audio[channel.id] || '', subtitles: prefs.subtitles, startTime });
  } catch (err) {
    hideLoading();
    if (token !== playToken) return;
    loadingNow = false;
    loadError = null; // load() rejected: its own error is handled here, once
    recover(classifyError(err), channel.id, token, attempt, err);
    return;
  }
  hideLoading();
  if (token !== playToken) return;
  loadingNow = false;
  lastProgressAt = performance.now(); // the stall clock starts when the load is done, not when it began
  if (!started) return;
  if (loadError && loadError.token === token) {
    // A fatal error that did not reject load() (e.g. a licence failure): recover now, not after a stall.
    const { detail } = loadError;
    loadError = null;
    recover(classifyError(detail), channel.id, token, attempt, detail);
    return;
  }
  loadedToken = token;
  loadedId = channel.id;
  onStarted();
}

function onLoadStart() {
  loadStartToken = playToken;
}

// The channel counts as started once its load resolved and the video is playing, in either order.
function onStarted() {
  if (loadedToken !== playToken || playingToken !== playToken) return;
  currentAttempt = 0;
  archiveResume = null;
  store.lastChannelId = loadedId;
  dispatch({ type: 'audioTracks', langs: player.audioLanguages(), current: player.currentAudio() });
  dispatch({ type: 'textTracks', langs: player.textLanguages(), current: player.currentText() });
}

// Runs the recovery policy for a failure (`error`, of kind `kind`) of channel `id` that was started under `token`.
async function recover(kind, id, token, attempt, error) {
  const action = recoveryAction({ kind, attempt });
  if (action.type === 'auth') {
    onAuthLost();
    return;
  }
  lastPlaybackError = errorSummary(kind, error, Date.now());
  if (state.archive && video.currentTime > 0) archiveResume = { id: state.archive.id, pos: video.currentTime };
  // Stop the picture, so the banner of this channel never sits over another channel's video.
  player.stop();
  clearTimeout(recoverTimer);
  recoverTimer = null;
  recovering = false;
  lastProgressAt = performance.now();
  if (action.type === 'fail') {
    failure = { id, message: action.message };
    render();
    return;
  }
  recovering = true;
  if (action.toast) showToast(el('toast'), action.toast);
  if (action.refreshChannels) {
    try {
      await refreshChannels({ maxAgeMs: CHANNELS_RETRY_MAX_AGE_MS });
    } catch {
      // retry with the list we have
    }
  }
  // A newer play, a pause or a logout bumps playToken and owns `recovering` from then on.
  if (token !== playToken || !watching || paused) return;
  if (!byId.has(id)) {
    recovering = false;
    failure = { id, message: PLAY_FAILED_MESSAGE };
    render();
    return;
  }
  clearTimeout(recoverTimer);
  recoverTimer = setTimeout(() => {
    recoverTimer = null;
    if (token !== playToken || !watching || paused) return;
    recovering = false;
    playChannel(id, action.attempt);
  }, action.ms);
}

function onPlaybackError(detail) {
  if (!detail || !watching || paused || state.currentId === null || state.radio) return;
  const kind = classifyError(detail);
  if (kind === 'offline') showToast(el('toast'), OFFLINE_MESSAGE);
  if (loadingNow) {
    // Load errors arrive through playChannel's catch, except fatal ones that do not reject load():
    // keep the first of those (of the new channel, not the outgoing one) for when load() resolves.
    if (detail.severity === 2 && loadStartToken === playToken && !loadError) loadError = { token: playToken, detail };
    return;
  }
  // A pending retry or a final failure owns the stream.
  if (recovering || failure) return;
  if (detail.severity !== 2) {
    // Shaka retries these itself, for live streams forever; the stall watchdog decides when to step in.
    lastError = detail;
    errorToken = playToken;
    return;
  }
  recover(kind, state.currentId, playToken, currentAttempt, detail);
}

// A picture that has not moved for STALL_MS counts as a fatal error of the current channel.
function checkStall() {
  if (!watching || paused || resuming || state.currentId === null || loadingNow || recovering) return;
  if (state.mustPickProfile) return; // playback is stopped until a profile is chosen
  if (state.archive && state.archivePaused) return;
  if (state.radio) return;
  if (failure && failure.id === state.currentId) return;
  if (performance.now() - lastProgressAt <= STALL_MS) return;
  const error = lastError && errorToken === playToken ? lastError : undefined;
  recover(error ? classifyError(error) : 'retryable', state.currentId, playToken, currentAttempt, error);
}

function stopPlayback() {
  playToken++;
  loadingNow = false;
  recovering = false;
  clearTimeout(recoverTimer);
  recoverTimer = null;
  el('loading').hidden = true;
  player.stop();
}

// Stops playback and drops the answers in flight for the session or profile that ends now.
function dropSession() {
  session++;
  failure = null;
  channelsFetch = null;
  dayFetch = null;
  pastDays.clear();
  pastLoading.clear();
  archiveResume = null;
  radioFetch = null;
  stopRadio();
  stopPlayback();
}

function endSession() {
  watching = false;
  if (shell) {
    shell.homeChannels('[]'); // the account's channels leave the home screen with it
    shell.watchNext('');
  }
  homeSent = null;
  watchedArchive = null;
  dropSession();
  favorites.reset(); // unsent favourite writes of the account are dropped
  clearTimeout(epgRetry);
  epgRetry = null;
  epgRetryMs = NETWORK_RETRY_MS;
  updates.stop(); // looks again after the next login
  dispatch({ type: 'logout' });
}

function onAuthLost() {
  if (!watching) return; // already logged out by a parallel request
  store.clearTokens();
  endSession();
  showLogin('Sesja wygasła');
}

// Wyloguj: forgets the account on this device; device settings (tv:prefs) and the device id stay.
function logout() {
  if (!watching) return;
  store.clearAccount();
  endSession();
  channelsAt = -Infinity;
  setChannels([]);
  showLogin();
}

// The profile to watch as: the remembered one, the only one, or null while the viewer picks (the picker is open).
async function ensureProfile(list) {
  const mine = session;
  const profiles = list || normalizeProfiles(await api.profiles());
  if (mine !== session) return null;
  if (!profiles.length) throw new ApiError(0, 'no profiles');
  const id = chooseProfile(profiles, store.profileId);
  if (id !== null) store.profileId = id;
  dispatch({ type: 'profiles', profiles, currentId: id, pick: id === null });
  return id;
}

// Another profile: its own channel list, favourites and start channel (User-Profile-Id follows store.profileId).
// Favourite writes queued for the old profile are still sent (favorites.load of the new one keeps them).
function switchProfile(id) {
  dropSession(); // answers for the old profile are stale
  store.profileId = id;
  store.cachedChannels = [];
  channelsAt = -Infinity;
  setChannels([]);
  dispatch({ type: 'profile', id });
  startWatching();
}

// The profile's favourites: the cached list at once, the server's when it answers (offline: the cached list stays).
function loadFavorites() {
  const mine = session;
  if (!store.profileId) return;
  favorites.load(store.profileId).catch((err) => {
    if (mine === session && err instanceof AuthError) onAuthLost();
  });
}

function setChannels(list) {
  channels = list;
  byId = new Map(list.map((c) => [c.id, c]));
  dispatch({ type: 'channels', channels: list });
}

// Fetches the channel list (fresh stream URIs) unless it is younger than maxAgeMs; one request at a time.
function refreshChannels({ maxAgeMs }) {
  if (performance.now() - channelsAt < maxAgeMs) return Promise.resolve();
  if (!channelsFetch) {
    const mine = session;
    const fetching = (async () => {
      try {
        const fresh = playableChannels(await api.channels(), { siteOrigin: provider.siteOrigin });
        if (mine !== session) return;
        store.cachedChannels = fresh;
        channelsAt = performance.now();
        setChannels(fresh);
      } catch (err) {
        if (mine === session && err instanceof AuthError) onAuthLost();
        throw err;
      } finally {
        if (channelsFetch === fetching) channelsFetch = null;
      }
    })();
    channelsFetch = fetching;
  }
  return channelsFetch;
}

// The launcher's favourites row follows the profile's favourites and what is on now.
function syncHome() {
  if (!shell || !watching) return;
  const json = JSON.stringify(homeChannels({ favorites: state.favorites, byId, epg, nowMs: Date.now() }));
  if (json === homeSent) return;
  homeSent = json;
  shell.homeChannels(json);
}

// An archived programme left before its end goes to "watch next"; one watched to the end leaves it.
function leaveWatchNext(w) {
  if (!shell) return;
  const unfinished = w && w.pos >= WATCH_NEXT_MIN_S && w.pos < w.duration - WATCH_NEXT_MIN_S;
  shell.watchNext(unfinished ? JSON.stringify(watchNextEntry({ ...w, channel: byId.get(w.archive.channelId) })) : '');
}

function syncWatchNext() {
  if (watchedArchive && (!state.archive || state.archive.id !== watchedArchive.archive.id)) {
    leaveWatchNext(watchedArchive);
    watchedArchive = null;
  }
}

// What a home screen tile asked to open; false when there is nothing (left) to open.
function openLaunch(starting) {
  const a = shell && launchAction(shell.takeLaunch(), { hasChannel: (id) => byId.has(id), nowMs: Date.now() });
  if (!a) return false;
  const id = a.channel || a.channelId;
  if (starting || state.currentId !== id || state.archive || state.radio) dispatch({ type: 'start', id });
  if (a.gone) showToast(el('toast'), NOT_IN_ARCHIVE);
  if (a.archive) {
    archiveResume = { id: a.archive.id, pos: a.pos };
    dispatch({ type: 'archiveStart', id, programme: a.archive });
  }
  return true;
}

function startPlayback() {
  if (openLaunch(true)) return;
  const id = startChannelId(prefs, (cid) => byId.has(cid), store.lastChannelId);
  const channel = startChannel(channels, id);
  if (channel) dispatch({ type: 'start', id: channel.id });
}

// profileList: the account's profiles when the login just read them.
async function startWatching(profileList = null) {
  const mine = session;
  watching = true;
  epgRetryMs = NETWORK_RETRY_MS;
  dispatch({ type: 'loggedIn' });
  // After a login only a profile of this account counts (another account may log in after "Sesja wygasła").
  const remembered = profileList && chooseProfile(profileList, store.profileId) !== String(store.profileId) ? null : store.profileId;
  if (remembered) {
    // A known profile plays at once from the cached list; the server's answers follow.
    loadFavorites();
    const cached = store.cachedChannels;
    if (cached && cached.length && !channels.length) setChannels(cached);
    if (state.currentId === null && channels.length) startPlayback();
  }
  setTimeout(() => { if (mine === session) prefetchDayOnce(); }, DAY_PREFETCH_DELAY_MS);
  try {
    // A remembered profile keeps playing when only the profile list fails (stage 0 never asked for it).
    const id = await ensureProfile(profileList).catch((err) => (remembered && !(err instanceof AuthError) ? remembered : Promise.reject(err)));
    if (mine !== session) return;
    if (id === null) {
      stopPlayback(); // the picker is open; selectProfile goes on from there
      return;
    }
    if (id !== remembered) loadFavorites();
    await refreshChannels({ maxAgeMs: 0 });
    if (mine !== session) return;
  } catch (err) {
    if (mine !== session) return;
    if (err instanceof AuthError) {
      onAuthLost();
      return;
    }
    showToast(el('toast'), OFFLINE_MESSAGE);
    if (!channels.length || !store.profileId) {
      setTimeout(() => { if (watching && mine === session) startWatching(); }, NETWORK_RETRY_MS);
      return;
    }
  }
  if (state.currentId === null || !byId.has(state.currentId)) startPlayback();
  refreshEpg();
  updates.start(); // once per run; the first look waits until the channel plays
}

// The EPG endpoint ignores its channel filter and answers for every channel: keep the playable ones.
const playableRows = (rows) => rows.filter((row) => row && byId.has(String(row.channelId)));

// Full-day EPG (00:00 today + 31 h) for all channels: one shared request per local day.
function ensureDay() {
  const fromS = midnightS();
  if (!dayFetch || dayFetch.fromS !== fromS) {
    const mine = session;
    const promise = api.epg('all', fromS, 31 * HOUR_S).then((rows) => {
      if (mine !== session) return;
      const kept = playableRows(rows);
      mergeEpg(epg, parseEpg(kept));
      for (const row of kept) daysLoaded.add(dayKey(String(row.channelId), fromS));
    });
    promise.catch(() => {
      if (dayFetch && dayFetch.promise === promise) dayFetch = null; // the next caller tries again
    });
    dayFetch = { fromS, promise };
  }
  return dayFetch.promise;
}

// Background full-day fetch, once per session: after the first picture or 10 s after start.
function prefetchDayOnce() {
  if (dayPrefetchSession === session || !watching || paused || !byId.size) return;
  dayPrefetchSession = session;
  ensureDay().catch((err) => {
    if (err instanceof AuthError) onAuthLost();
  });
}

async function refreshEpg() {
  const mine = session;
  const nowS = Math.floor(Date.now() / 1000);
  try {
    const rows = await api.epg('all', nowS - 3 * HOUR_S, 9 * HOUR_S);
    if (mine !== session) return;
    mergeEpg(epg, parseEpg(playableRows(rows)));
    pruneEpg(epg, Date.now() - ARCHIVE_MS - 24 * HOUR_S * 1000); // the Przewodnik reaches the archive's days
    epgOkAt = performance.now();
    epgRetryMs = NETWORK_RETRY_MS;
    clearTimeout(epgRetry);
    epgRetry = null;
    render();
  } catch (err) {
    if (mine !== session) return;
    if (err instanceof AuthError) { onAuthLost(); return; }
    if (paused) return; // resume refreshes a stale EPG
    clearTimeout(epgRetry);
    epgRetry = setTimeout(() => { epgRetry = null; if (watching && !paused) refreshEpg(); }, epgRetryMs);
    epgRetryMs = Math.min(epgRetryMs * 2, EPG_RETRY_MAX_MS);
  }
}

async function loadSchedule(id) {
  scheduleItems = null;
  render();
  try {
    if (!daysLoaded.has(dayKey(id, midnightS()))) await ensureDay();
  } catch (err) {
    if (err instanceof AuthError) {
      onAuthLost();
      return;
    }
    showToast(el('toast'), OFFLINE_MESSAGE);
  }
  if (state.overlay !== 'schedule' || state.cursorId !== id) return;
  scheduleItems = daySchedule(epg.get(id), Date.now());
  const nowIndex = Math.max(0, scheduleItems.findIndex((p) => p.state !== 'past'));
  dispatch({ type: 'scheduleReady', length: scheduleItems.length, nowIndex });
}

// The EPG of a local day before today that the Przewodnik's window reaches (today comes with ensureDay).
function loadPastDay(fromMs) {
  const d = new Date(fromMs);
  d.setHours(0, 0, 0, 0);
  const dayS = Math.floor(d.getTime() / 1000);
  if (dayS >= midnightS() || pastDays.has(dayS)) return;
  const mine = session;
  const request = api.epg('all', dayS, 24 * HOUR_S).finally(() => pastLoading.delete(dayS)).then((rows) => {
    if (mine !== session) return;
    mergeEpg(epg, parseEpg(playableRows(rows)));
    render();
  }, (err) => {
    if (pastDays.get(dayS) === request) pastDays.delete(dayS); // the next move there tries again
    if (err instanceof AuthError) onAuthLost();
    else render();
  });
  pastDays.set(dayS, request);
  pastLoading.add(dayS);
}

function render() {
  const archiveClock = state.archive ? player.position() : null;
  renderView(els, { state, byId, epg, nowMs: Date.now(), failure, scheduleItems, about, grid, archiveClock, radioById, gridLoading: pastLoading.size > 0 });
  syncHome();
  syncWatchNext();
}

listenKeys(document, { isLogin: () => state.screen === 'login', onKey: (key) => dispatch({ type: 'key', key }) });

video.addEventListener('playing', () => {
  lastProgressAt = performance.now();
  // Until the new channel's load() begins, a 'playing' still comes from the outgoing stream.
  if (loadStartToken === playToken) {
    playingToken = playToken;
    onStarted();
  }
  prefetchDayOnce();
});

video.addEventListener('ended', () => {
  if (watchedArchive) watchedArchive.pos = watchedArchive.duration; // watched to the end
  if (state.archive) dispatch({ type: 'archiveEnded' });
});

video.addEventListener('timeupdate', () => {
  const t = video.currentTime;
  if (t > lastTime) lastProgressAt = performance.now();
  if (state.archive && t > 0) watchedArchive = { archive: state.archive, ...player.position() };
  lastTime = t;
});

window.tv = {
  onBack() { dispatch({ type: 'key', key: 'back' }); },
  // A home screen tile while the app runs (a cold start reads it in startPlayback).
  onLaunch() {
    if (watching && !state.mustPickProfile && state.currentId !== null) openLaunch(false);
  },
  // Remote keys the shell passes by name: 'menu', 'guide', 'info', 'last', 'audio'.
  onKey(name) {
    if (state.screen === 'watch') dispatch({ type: 'key', key: String(name) });
  },
  // A phone's sealed login, passed on by the shell's server (base64url strings).
  onPhoneLogin(nonce, cipher) {
    phoneLogin.receive(String(nonce), String(cipher));
  },
  // The shell's download of an update: percent 0–100, then 'error' or 'cancelled' (the system installer takes over on success).
  onUpdateProgress(percent) { dispatch({ type: 'updateProgress', percent: Number(percent) || 0 }); },
  onUpdateResult(result) { dispatch({ type: 'updateResult', result: String(result) }); },
  onPause() {
    phoneLogin.stop({ graceful: false });
    paused = true;
    if (state.archive && video.currentTime > 0) archiveResume = { id: state.archive.id, pos: video.currentTime }; // resume plays on from here
    if (watchedArchive) leaveWatchNext(watchedArchive); // the viewer may not come back through this app
    stopRadio();
    stopPlayback();
    clearTimeout(epgRetry);
    epgRetry = null;
    lastProgressAt = performance.now();
  },
  async onResume() {
    paused = false;
    if (!el('login').hidden) phoneLogin.start(); // the shell stopped the server on pause
    if (!watching || state.mustPickProfile) return;
    lastProgressAt = performance.now(); // no stall verdict from before the pause
    epgRetryMs = NETWORK_RETRY_MS;
    if (performance.now() - epgOkAt > EPG_REFRESH_MS) refreshEpg();
    loadFavorites();
    const mine = session;
    const token = playToken;
    if (performance.now() - channelsAt > CHANNELS_RESUME_MAX_AGE_MS) {
      resuming = true;
      try {
        await refreshChannels({ maxAgeMs: CHANNELS_RESUME_MAX_AGE_MS });
      } catch {
        // play from the list we have
      } finally {
        resuming = false;
      }
      if (paused || !watching || mine !== session) return;
      if (token !== playToken) return; // a zap during the refresh already started a channel
    }
    if (state.radio && radioById.has(state.radio)) playRadio(state.radio);
    else if (state.currentId !== null && byId.has(state.currentId)) playChannel(state.currentId);
    else startPlayback();
  },
};

// Debug hooks for scripts/smoke.mjs (over the WebView's DevTools); none of them returns a secret.
window.__tv = {
  get state() { return state; },
  get channelCount() { return channels.length; },
  video,
  tracks: () => player.tracks(),
  audio: () => ({ langs: player.audioLanguages(), current: player.currentAudio() }),
  optionRows: () => optionsRows(state),
  settingRows: () => settingsRows(state),
  railKeys: () => railItems(state.catalog, state).map((i) => i.key),
  favoritesSettled: () => favorites.settled(),
  phoneLink: () => phoneLogin.info(), // where the phone login server listens; never the key
  async refreshFavorites() {
    await favorites.load(store.profileId);
    return favorites.ids();
  },
};

setInterval(() => { if (watching && !paused) refreshEpg(); }, EPG_REFRESH_MS);
setInterval(() => { if (watching && !paused) render(); }, CLOCK_MS);
setInterval(() => { if (watching && !paused && state.archive && state.banner) render(); }, ARCHIVE_CLOCK_MS);
setInterval(checkStall, WATCHDOG_MS);

dispatch({ type: 'prefs', prefs });
player.setQuality(prefs.quality);
if (store.session) {
  hideLogin();
  startWatching();
} else {
  showLogin();
}
