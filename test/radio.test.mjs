import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStations, listOf } from '../web/js/radio.js';

test('stations: radio items with an https stream, in group order, each once', () => {
  const st = (id, title, extra = {}) => ({ productId: id, title, customPlayer: 'radio', externalUri: `https://audio.example/${id}`, imageUrl: `https://img/${id}.png`, ...extra });
  const groups = [
    { title: 'Główne', items: { 0: st('1', 'RMF FM'), 1: st('2', 'ZET') } },
    { title: 'Lokalne', items: [st('2', 'ZET'), st('3', 'Łódź'), st('4', 'Film', { customPlayer: null }), st('5', 'http', { externalUri: 'http://x' })] },
  ];
  assert.deepEqual(parseStations(groups), [
    { id: '1', title: 'RMF FM', group: 'Główne', logo: 'https://img/1.png', uri: 'https://audio.example/1' },
    { id: '2', title: 'ZET', group: 'Główne', logo: 'https://img/2.png', uri: 'https://audio.example/2' },
    { id: '3', title: 'Łódź', group: 'Lokalne', logo: 'https://img/3.png', uri: 'https://audio.example/3' },
  ]);
  assert.deepEqual(listOf(null), []);
});
