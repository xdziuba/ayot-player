import { esc } from './dom.js';

export const LOGOUT_QUESTION = 'Wylogować? OK — tak, Wstecz — nie';

// lines: [label, value] pairs from diagnostics.aboutLines, or null while they load.
export function aboutHtml(lines) {
  const head = '<div class="m-title">Informacje</div>';
  if (!lines) return `${head}<div class="m-text">Ładowanie…</div>`;
  return head + lines.map(([label, value]) => `<div class="m-row"><span class="m-label">${esc(label)}</span><span class="m-value">${esc(value)}</span></div>`).join('');
}

export const SLEEP_WARNING = 'Aplikacja zamknie się za minutę. Naciśnij dowolny przycisk, aby oglądać dalej.';

export function sleepHtml() {
  return `<div class="m-title">Wyłącznik czasowy</div><div class="m-text">${esc(SLEEP_WARNING)}</div>`;
}

export function logoutHtml() {
  return `<div class="m-title">Wyloguj</div><div class="m-text">${esc(LOGOUT_QUESTION)}</div>`;
}

// Tiles in the order given: the first letter of the name, the name, "dziecięcy" for a kid profile.
export function profilesHtml({ profiles, index, currentId }) {
  const tiles = profiles.map((p, i) => {
    const cls = ['tile', i === index ? 'is-cursor' : '', p.id === currentId ? 'is-current' : ''].filter(Boolean).join(' ');
    const letter = (Array.from(String(p.name || '?'))[0] || '?').toUpperCase();
    const kid = p.isKid ? '<div class="t-kid">dziecięcy</div>' : '';
    return `<div class="${cls}"><div class="t-letter">${esc(letter)}</div><div class="t-name">${esc(p.name)}</div>${kid}</div>`;
  }).join('');
  return `<div class="m-title">Wybierz profil</div><div class="tiles">${tiles}</div>`;
}
