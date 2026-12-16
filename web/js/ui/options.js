import { esc } from './dom.js';
import { audioLabel, subtitlesLabel } from '../audio.js';

// rows: optionsRows(state) ('previous' | 'audio' | 'subtitles' | 'favorite'); index: the cursor.
export function optionsHtml({ rows, index, previousName, audio, subtitles = '', favorite }) {
  const text = {
    previous: `Poprzedni kanał: ${previousName}`,
    audio: `Dźwięk: ${audioLabel(audio)}`,
    subtitles: `Napisy: ${subtitlesLabel(subtitles)}`,
    favorite: favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych',
  };
  return rows.map((row, i) => `<div class="m-row${i === index ? ' is-cursor' : ''}"><span class="m-label">${esc(text[row])}</span></div>`).join('');
}
