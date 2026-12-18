import { esc } from './dom.js';
import { audioLabel, subtitlesLabel } from '../audio.js';

// rows: optionsRows(state) ('previous' | 'audio' | 'subtitles' | 'favorite' | 'sleep' | 'startOver'); index: the cursor.
export function optionsHtml({ rows, index, previousName, audio, subtitles = '', favorite, sleepMinutes = 0 }) {
  const text = {
    previous: `Poprzedni kanał: ${previousName}`,
    audio: `Dźwięk: ${audioLabel(audio)}`,
    subtitles: `Napisy: ${subtitlesLabel(subtitles)}`,
    favorite: favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych',
    sleep: `Wyłącznik czasowy: ${sleepMinutes ? `${sleepMinutes} min` : 'wyłączony'}`,
    startOver: 'Oglądaj od początku',
  };
  return rows.map((row, i) => `<div class="m-row${i === index ? ' is-cursor' : ''}"><span class="m-label">${esc(text[row])}</span></div>`).join('');
}
