import { esc } from './dom.js';
import { icon } from './icons.js';
import { audioLabel, subtitlesLabel } from '../audio.js';

// rows: optionsRows(state) ('previous' | 'audio' | 'subtitles' | 'favorite' | 'sleep' | 'startOver'); index: the cursor.
// Each row: an icon, what it does, and its current value on the right.
export function optionsHtml({ rows, index, previousName, audio, subtitles = '', favorite, sleepMinutes = 0 }) {
  const row = {
    previous: ['back', 'Poprzedni kanał', previousName],
    audio: ['audio', 'Dźwięk', audioLabel(audio)],
    subtitles: ['subtitles', 'Napisy', subtitlesLabel(subtitles)],
    favorite: favorite ? ['starFill', 'Usuń z ulubionych', ''] : ['star', 'Dodaj do ulubionych', ''],
    sleep: ['timer', 'Wyłącznik czasowy', sleepMinutes ? `${sleepMinutes} min` : 'wyłączony'],
    startOver: ['startOver', 'Oglądaj od początku', ''],
  };
  return '<div class="m-title">Opcje</div>' + rows.map((name, i) => {
    const [ic, label, value] = row[name];
    return `<div class="m-row${i === index ? ' is-cursor' : ''}">${icon(ic)}<span class="m-label">${esc(label)}</span>${value ? `<span class="m-value">${esc(value)}</span>` : ''}</div>`;
  }).join('');
}
