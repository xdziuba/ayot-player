// Audio track names for the screen, and stepping through a channel's languages.
const NAMES = { pl: 'polski', en: 'angielski', org: 'oryginalny', de: 'niemiecki' };

export function audioLabel(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c || c === 'und') return 'domyślny';
  return NAMES[c] || c.toUpperCase();
}

// A subtitle language for the screen; '' is subtitles off.
export function subtitlesLabel(code) {
  return code ? audioLabel(code) : 'wyłączone';
}

// The language after (dir 1) or before (dir -1) `current`, wrapping; an unknown current gives the first.
export function nextLanguage(langs, current, dir) {
  if (!langs.length) return null;
  const i = langs.indexOf(current);
  if (i < 0) return langs[0];
  const n = langs.length;
  return langs[(((i + dir) % n) + n) % n];
}
