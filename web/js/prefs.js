// Device settings kept in localStorage (tv:prefs): defaults for anything missing, broken or unknown.
export const QUALITIES = ['auto', 'max', 'saver'];

const FILTER = /^(all|fav|cat:.+)$/;

export function readPrefs(raw) {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const audio = {};
  if (p.audio && typeof p.audio === 'object' && !Array.isArray(p.audio)) {
    for (const [id, lang] of Object.entries(p.audio)) if (typeof lang === 'string' && lang) audio[id] = lang;
  }
  return {
    quality: QUALITIES.includes(p.quality) ? p.quality : 'auto',
    startChannel: typeof p.startChannel === 'string' && p.startChannel ? p.startChannel : 'last',
    hideHomeOnly: p.hideHomeOnly === true,
    filter: typeof p.filter === 'string' && FILTER.test(p.filter) ? p.filter : 'all',
    audio, // channel id -> audio language chosen for it
    subtitles: typeof p.subtitles === 'string' ? p.subtitles : '', // language shown on every channel that has it; '' = off
    radioFavorites: Array.isArray(p.radioFavorites) ? p.radioFavorites.filter((id) => typeof id === 'string') : [], // station ids, kept on this device
  };
}

// The channel to start with: the chosen one while it is on the list, else the last watched.
export function startChannelId(prefs, hasChannel, lastChannelId) {
  return prefs.startChannel !== 'last' && hasChannel(prefs.startChannel) ? prefs.startChannel : lastChannelId;
}
