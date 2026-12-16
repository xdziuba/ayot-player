import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfiles, chooseProfile, canSwitchProfile } from '../web/js/profiles.js';

const raw = [
  { id: 7, profile_name: 'Dzieci', isKid: true, order: 2, iconId: 3, last_use: 0, version: 1 },
  { id: 5, profile_name: 'Jan', isKid: false, order: 1 },
  null,
  { profile_name: 'bez id' },
];

test('normalizeProfiles keeps id, name and kid flag, in the account order', () => {
  assert.deepEqual(normalizeProfiles(raw), [
    { id: '5', name: 'Jan', isKid: false, order: 1 },
    { id: '7', name: 'Dzieci', isKid: true, order: 2 },
  ]);
  assert.deepEqual(normalizeProfiles(undefined), []);
});

test('chooseProfile keeps the remembered profile while it exists', () => {
  const list = normalizeProfiles(raw);
  assert.equal(chooseProfile(list, '7'), '7');
  assert.equal(chooseProfile(list, 7), '7');
});

test('chooseProfile asks (null) with several profiles and none remembered or a vanished one', () => {
  const list = normalizeProfiles(raw);
  assert.equal(chooseProfile(list, null), null);
  assert.equal(chooseProfile(list, '999'), null);
});

test('chooseProfile takes the only profile without asking', () => {
  const one = normalizeProfiles([{ id: 5, profile_name: 'Jan' }]);
  assert.equal(chooseProfile(one, null), '5');
  assert.equal(chooseProfile(one, '999'), '5');
  assert.equal(chooseProfile([], null), null);
});

test('canSwitchProfile: only with two or more profiles, never from a kid profile', () => {
  const list = normalizeProfiles(raw);
  assert.equal(canSwitchProfile(list, '5'), true);
  assert.equal(canSwitchProfile(list, '7'), false);
  assert.equal(canSwitchProfile(normalizeProfiles([{ id: 5 }]), '5'), false);
});
