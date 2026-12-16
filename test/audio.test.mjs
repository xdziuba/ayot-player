import test from 'node:test';
import assert from 'node:assert/strict';
import { audioLabel, subtitlesLabel, nextLanguage } from '../web/js/audio.js';

test('audioLabel names the known languages in Polish', () => {
  assert.equal(audioLabel('pl'), 'polski');
  assert.equal(audioLabel('en'), 'angielski');
  assert.equal(audioLabel('org'), 'oryginalny');
  assert.equal(audioLabel('de'), 'niemiecki');
  assert.equal(audioLabel('PL'), 'polski');
});

test('audioLabel upper-cases other codes and calls a missing one the default', () => {
  assert.equal(audioLabel('fr'), 'FR');
  assert.equal(audioLabel(''), 'domyślny');
  assert.equal(audioLabel('und'), 'domyślny');
  assert.equal(audioLabel(undefined), 'domyślny');
});

test('nextLanguage steps both ways with wrap-around', () => {
  assert.equal(nextLanguage(['pl', 'en'], 'pl', 1), 'en');
  assert.equal(nextLanguage(['pl', 'en'], 'en', 1), 'pl');
  assert.equal(nextLanguage(['pl', 'en', 'de'], 'pl', -1), 'de');
  assert.equal(nextLanguage(['pl', 'en'], 'fr', 1), 'pl');
  assert.equal(nextLanguage([], 'pl', 1), null);
});

test('subtitle labels: off, then the language name', () => {
  assert.equal(subtitlesLabel(''), 'wyłączone');
  assert.equal(subtitlesLabel('pl'), 'polski');
});
