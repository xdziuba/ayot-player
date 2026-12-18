import { esc } from './dom.js';
import { icon } from './icons.js';
import { NOTES_LINES, UPDATE_BUTTONS, noteLines } from '../nav/update.js';

export const UPDATE_FAILED = 'Nie udało się pobrać aktualizacji';
const BUTTON_LABELS = { install: 'Zainstaluj', later: 'Później' };

export function updateHtml(u) {
  const head = `<div class="m-title">Dostępna nowa wersja ${esc(u.version)}</div>`;
  if (u.phase === 'download') {
    return `${head}<div class="m-text">Pobieranie… ${u.percent}%</div><div class="bar u-bar"><i style="width:${u.percent}%"></i></div>`;
  }
  if (u.phase === 'error') {
    return `${head}<div class="m-text">${UPDATE_FAILED}</div><div class="u-buttons"><span class="u-button is-cursor">Zamknij</span></div>`;
  }
  const lines = noteLines(u.notes);
  const shown = lines.slice(u.scroll, u.scroll + NOTES_LINES).map((line) => `<div class="u-line">${esc(line) || '&nbsp;'}</div>`).join('');
  const more = u.scroll + NOTES_LINES < lines.length ? `<div class="u-more">${icon('down')}więcej</div>` : '';
  const buttons = UPDATE_BUTTONS.map((b, i) => `<span class="u-button${i === u.button ? ' is-cursor' : ''}">${BUTTON_LABELS[b]}</span>`).join('');
  return `${head}<div class="u-notes">${shown}</div>${more}<div class="u-buttons">${buttons}</div>`;
}
