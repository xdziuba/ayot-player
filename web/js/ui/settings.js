import { esc } from './dom.js';
import { icon } from './icons.js';

export const QUALITY_LABELS = { auto: 'Automatyczna', max: 'Najwyższa', saver: 'Oszczędna' };
export const KID_LOCK_TEXT = 'Zmiana profilu: wyloguj się i zaloguj ponownie';
const LABELS = {
  profile: 'Profil',
  quality: 'Jakość obrazu',
  start: 'Kanał startowy',
  homeOnly: 'Kanały tylko w sieci operatora',
  autostart: 'Uruchamiaj po włączeniu',
  about: 'Informacje',
  updates: 'Sprawdź aktualizacje',
  logout: 'Wyloguj',
};
const ICONS = { profile: 'profile', quality: 'quality', start: 'tv', homeOnly: 'home', autostart: 'power', about: 'info', updates: 'updates', logout: 'logout' };
// Rows whose value changes with Left/Right; the others open something.
const CHOICES = new Set(['quality', 'start', 'homeOnly', 'autostart']);

// The value shown beside each row. nameOf(id) gives a channel's name ('' when it is not on the list).
export function settingValues(s, nameOf) {
  const profile = s.profiles.find((p) => p.id === s.profileId);
  const startName = s.startChannel === 'last' ? '' : nameOf(s.startChannel);
  let start = 'Ostatni oglądany'; // also for a start channel that left the list
  if (startName) start = s.startChannel === s.currentId ? `${startName} (obecny)` : startName;
  return {
    profile: profile ? (profile.isKid ? KID_LOCK_TEXT : profile.name) : '',
    quality: QUALITY_LABELS[s.quality] || QUALITY_LABELS.auto,
    start,
    homeOnly: s.hideHomeOnly ? 'Ukryj' : 'Pokazuj',
    autostart: s.autostart.on ? 'Tak' : 'Nie',
  };
}

export function settingsHtml({ rows, index, values }) {
  return '<div class="m-title">Ustawienia</div>' + rows.map((row, i) => {
    const cursor = i === index;
    let value = icon('right');
    if (CHOICES.has(row)) value = cursor ? `${icon('left')}${esc(values[row])}${icon('right')}` : esc(values[row]);
    else if (values[row]) value = esc(values[row]);
    return `<div class="m-row${cursor ? ' is-cursor' : ''}">${icon(ICONS[row])}<span class="m-label">${LABELS[row]}</span><span class="m-value">${value}</span></div>`;
  }).join('');
}
