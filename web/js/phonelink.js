// A login sealed for the TV: tweetnacl secretbox (XSalsa20-Poly1305) under the one-time key from the QR code.
// Shared by the TV page and the phone page; pure, no DOM. Functions take the `nacl` object (window.nacl on pages).

export const SESSION_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 5;
export const KEY_BYTES = 32;
export const STATES = ['waiting', 'pending', 'ok', 'wrong', 'blocked', 'offline', 'busy', 'stale'];
const BLOCK = 256; // the plaintext is padded to a multiple of this, so its length does not tell the password's length
const MAX_PLAIN = 1024;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// base64url without '=' padding.
export const b64url = {
  encode(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
      const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const n = (bytes[i] << 16) | (b1 << 8) | b2;
      out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
      if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
      if (i + 2 < bytes.length) out += ALPHABET[n & 63];
    }
    return out;
  },
  // Uint8Array, or null for text that is not base64url.
  decode(text) {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
    const out = new Uint8Array(Math.floor((text.length * 6) / 8));
    let value = 0;
    let bits = 0;
    let j = 0;
    for (const ch of text) {
      value = (value << 6) | ALPHABET.indexOf(ch);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[j++] = (value >> bits) & 255;
        value &= (1 << bits) - 1;
      }
    }
    return out;
  },
};

// { nonce, cipher } as base64url; RangeError when the login and password do not fit in 1024 bytes.
export function seal(nacl, key, { login, password }) {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, login, password }));
  if (json.length > MAX_PLAIN) throw new RangeError('login too long');
  const plain = new Uint8Array(Math.max(BLOCK, Math.ceil(json.length / BLOCK) * BLOCK)).fill(0x20); // JSON ignores trailing spaces
  plain.set(json);
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  return { nonce: b64url.encode(nonce), cipher: b64url.encode(nacl.secretbox(plain, nonce, key)) };
}

// { login, password }, or null for anything not sealed with this key in this format.
export function open(nacl, key, nonce, cipher) {
  const n = b64url.decode(nonce);
  const c = b64url.decode(cipher);
  if (!n || !c || n.length !== nacl.secretbox.nonceLength) return null;
  let data;
  try {
    const plain = nacl.secretbox.open(c, n, key);
    if (!plain) return null;
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
  } catch {
    return null;
  }
  if (!data || data.v !== 1 || typeof data.login !== 'string' || typeof data.password !== 'string') return null;
  if (!data.login || !data.password) return null;
  return { login: data.login, password: data.password };
}

// The address in the QR code; the key rides after '#', which the phone's browser never sends.
export function phoneUrl({ host, port, session }, key) {
  return `http://${host}:${port}/s/${session}/#${b64url.encode(key)}`;
}
