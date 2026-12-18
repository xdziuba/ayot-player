import test from 'node:test';
import assert from 'node:assert/strict';
import {
  catalogEntry, visible, filterIds, railItems, stepIn, idByNumber, FILTER_ALL, FILTER_FAV, RAIL_SETTINGS,
} from '../web/js/filters.js';

const news = { id: '2', name: 'Informacje', pos: 2 };
const sport = { id: '13', name: 'Sport', pos: 7 };
const kids = { id: '15', name: 'Dla dzieci', pos: 8 };
const catalog = [
  { id: 'a', lcn: 1, homeOnly: false, categories: [news] },
  { id: 'b', lcn: 2, homeOnly: true, categories: [sport] },
  { id: 'c', lcn: 5, homeOnly: false, categories: [sport] },
  { id: 'd', lcn: 9, homeOnly: true, categories: [kids] },
];

test('catalogEntry keeps what navigation needs and numbers by position when there is no number', () => {
  assert.deepEqual(catalogEntry({ id: 173, lcn: 1, homeOnly: true, categories: [sport], name: 'x', uri: 'u' }),
    { id: '173', lcn: 1, homeOnly: true, categories: [sport] });
  assert.deepEqual(catalogEntry({ id: 'z' }, 4), { id: 'z', lcn: 5, homeOnly: false, categories: [] });
});

test('filterIds: all, favourites in number order, one category', () => {
  const base = { favorites: ['c', 'a', 'zz'], hideHomeOnly: false };
  assert.deepEqual(filterIds(catalog, { ...base, filter: FILTER_ALL }), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: FILTER_FAV }), ['a', 'c']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: 'cat:13' }), ['b', 'c']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: 'cat:404' }), []);
});

test('hiding channels limited to the operator network removes them from every list', () => {
  const base = { favorites: ['b', 'c'], hideHomeOnly: true };
  assert.deepEqual(visible(catalog, true).map((c) => c.id), ['a', 'c']);
  assert.deepEqual(visible(catalog, false).map((c) => c.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: FILTER_ALL }), ['a', 'c']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: FILTER_FAV }), ['c']);
  assert.deepEqual(filterIds(catalog, { ...base, filter: 'cat:15' }), []);
});

test('railItems: all, favourites, categories with a visible channel by position, settings', () => {
  assert.deepEqual(railItems(catalog, { hideHomeOnly: false }), [
    { key: 'guide', label: 'Przewodnik' },
    { key: 'radio', label: 'Radio' },
    { key: 'all', label: 'Wszystkie' },
    { key: 'fav', label: 'Ulubione' },
    { key: 'cat:2', label: 'Informacje' },
    { key: 'cat:13', label: 'Sport' },
    { key: 'cat:15', label: 'Dla dzieci' },
    { key: RAIL_SETTINGS, label: 'Ustawienia' },
  ]);
  assert.deepEqual(railItems(catalog, { hideHomeOnly: true }).map((i) => i.key), ['guide', 'radio', 'all', 'fav', 'cat:2', 'cat:13', 'settings']);
});

test('stepIn wraps inside the list and steps from an outside channel to the nearest by number', () => {
  const ids = ['a', 'c'];
  assert.equal(stepIn(ids, catalog, 'a', 1), 'c');
  assert.equal(stepIn(ids, catalog, 'c', 1), 'a');
  assert.equal(stepIn(ids, catalog, 'a', -1), 'c');
  assert.equal(stepIn(ids, catalog, 'b', 1), 'c', 'b is 2: the next listed number above is c (5)');
  assert.equal(stepIn(ids, catalog, 'b', -1), 'a', 'below it is a (1)');
  assert.equal(stepIn(ids, catalog, 'd', 1), 'a', 'nothing above 9: wraps to the first');
  assert.equal(stepIn(['c'], catalog, 'a', -1), 'c', 'nothing below 1: wraps to the last');
  assert.equal(stepIn(ids, catalog, 'unknown', 1), 'a');
  assert.equal(stepIn(ids, catalog, null, -1), 'a');
  assert.equal(stepIn([], catalog, 'a', 1), null);
});

test('idByNumber finds a visible channel by its number', () => {
  assert.equal(idByNumber(catalog, '5', false), 'c');
  assert.equal(idByNumber(catalog, '005', false), 'c');
  assert.equal(idByNumber(catalog, '2', false), 'b');
  assert.equal(idByNumber(catalog, '2', true), null);
  assert.equal(idByNumber(catalog, '420', false), null);
});
