import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { b64url, seal, open, phoneUrl, STATES, SESSION_MS, MAX_ATTEMPTS, KEY_BYTES } from '../web/js/phonelink.js';

// The repo is "type": "module", so nacl.js loads as ESM: no `module`, it assigns window-style `self.nacl`.
globalThis.self ??= globalThis;
createRequire(import.meta.url)('../web/vendor/nacl.js');
const nacl = globalThis.nacl;
const newKey = () => nacl.randomBytes(KEY_BYTES);

test('b64url round-trips every length and uses the url-safe alphabet', () => {
  for (let len = 0; len < 40; len += 1) {
    const bytes = nacl.randomBytes(len);
    const text = b64url.encode(bytes);
    assert.match(text, /^[A-Za-z0-9_-]*$/);
    assert.equal(text.length, Math.ceil((len * 4) / 3));
    assert.deepEqual(b64url.decode(text), bytes);
  }
  assert.equal(b64url.encode(new Uint8Array([251, 255])), '-_8');
});

test('b64url.decode rejects text outside the alphabet or of an impossible length', () => {
  assert.equal(b64url.decode('ab+c'), null);
  assert.equal(b64url.decode('abc='), null);
  assert.equal(b64url.decode('abcde'), null);
  assert.equal(b64url.decode(42), null);
});

test('a sealed login opens with the same key', () => {
  const key = newKey();
  const sealed = seal(nacl, key, { login: 'jan@example.com', password: 'zażółć 🔑' });
  assert.deepEqual(open(nacl, key, sealed.nonce, sealed.cipher), { login: 'jan@example.com', password: 'zażółć 🔑' });
});

test('every seal uses a fresh 24-byte nonce', () => {
  const key = newKey();
  const a = seal(nacl, key, { login: 'a', password: 'b' });
  const b = seal(nacl, key, { login: 'a', password: 'b' });
  assert.notEqual(a.nonce, b.nonce);
  assert.notEqual(a.cipher, b.cipher);
  assert.equal(a.nonce.length, 32);
});

test('the plaintext is padded to 256-byte blocks', () => {
  const key = newKey();
  const size = (password) => b64url.decode(seal(nacl, key, { login: 'a', password }).cipher).length - nacl.secretbox.overheadLength;
  assert.equal(size('x'), 256);
  assert.equal(size('x'.repeat(200)), 256);
  assert.equal(size('x'.repeat(300)), 512);
  assert.equal(size('x'.repeat(990)), 1024);
});

test('a login over 1024 bytes is refused before sealing', () => {
  assert.throws(() => seal(nacl, newKey(), { login: 'a', password: 'x'.repeat(1000) }), RangeError);
});

test('open gives null for a wrong key, a changed cipher or a bad nonce', () => {
  const key = newKey();
  const { nonce, cipher } = seal(nacl, key, { login: 'a', password: 'b' });
  assert.equal(open(nacl, newKey(), nonce, cipher), null);
  const bytes = b64url.decode(cipher);
  bytes[20] ^= 1;
  assert.equal(open(nacl, key, nonce, b64url.encode(bytes)), null);
  assert.equal(open(nacl, key, nonce.slice(0, 30), cipher), null);
  assert.equal(open(nacl, key, 'not base64!', cipher), null);
  assert.equal(open(nacl, key, nonce, ''), null);
});

test('open gives null for a sealed message of another shape', () => {
  const key = newKey();
  const raw = (value) => {
    const n = nacl.randomBytes(24);
    const c = nacl.secretbox(new TextEncoder().encode(JSON.stringify(value)), n, key);
    return [b64url.encode(n), b64url.encode(c)];
  };
  assert.equal(open(nacl, key, ...raw({ v: 2, login: 'a', password: 'b' })), null);
  assert.equal(open(nacl, key, ...raw({ v: 1, login: '', password: 'b' })), null);
  assert.equal(open(nacl, key, ...raw({ v: 1, login: 'a' })), null);
  assert.equal(open(nacl, key, ...raw('text')), null);
  assert.equal(open(nacl, key, ...raw(null)), null);
  const n = nacl.randomBytes(24);
  const notUtf8 = nacl.secretbox(new Uint8Array([0xff, 0xfe]), n, key);
  assert.equal(open(nacl, key, b64url.encode(n), b64url.encode(notUtf8)), null);
});

test('phoneUrl puts the session in the path and the key after #', () => {
  const key = new Uint8Array(32);
  assert.equal(phoneUrl({ host: '192.168.1.30', port: 41234, session: 'ab12' }, key), `http://192.168.1.30:41234/s/ab12/#${'A'.repeat(43)}`);
});

test('the shared constants', () => {
  assert.equal(SESSION_MS, 600000);
  assert.equal(MAX_ATTEMPTS, 5);
  assert.equal(KEY_BYTES, 32);
  assert.deepEqual(STATES, ['waiting', 'pending', 'ok', 'wrong', 'blocked', 'offline', 'busy', 'stale']);
});
