import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const provider = JSON.parse(readFileSync(new URL('../web/provider.json', import.meta.url), 'utf8'));

test('provider.json: siteOrigin is an https origin without path', () => {
  assert.equal(typeof provider.siteOrigin, 'string');
  const u = new URL(provider.siteOrigin);
  assert.equal(u.protocol, 'https:');
  assert.equal(u.origin, provider.siteOrigin);
});

test('provider.json: apiBase is https and ends with a slash', () => {
  assert.equal(new URL(provider.apiBase).protocol, 'https:');
  assert.ok(provider.apiBase.endsWith('/'));
});

test('provider.json: platform is a non-empty string and there are no other keys', () => {
  assert.equal(typeof provider.platform, 'string');
  assert.ok(provider.platform.length > 0);
  assert.deepEqual(Object.keys(provider).sort(), ['apiBase', 'platform', 'siteOrigin']);
});
