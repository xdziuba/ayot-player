import { esc } from './dom.js';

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
// Rows whose value changes with ←/→.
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
    about: '›',
    updates: '›',
    logout: '›',
  };
}

export function settingsHtml({ rows, index, values }) {
  return '<div class="m-title">Ustawienia</div>' + rows.map((row, i) => {
    const cls = ['m-row', CHOICES.has(row) ? 'is-choice' : '', i === index ? 'is-cursor' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}"><span class="m-label">${LABELS[row]}</span><span class="m-value">${esc(values[row])}</span></div>`;
  }).join('');
}
