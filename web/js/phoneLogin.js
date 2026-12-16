// The TV side of logging in from a phone: one session at a time (a key here, a session id in the shell's server),
// its QR address and its state. Pure logic: the shell, the clock and the login itself are passed in.
import { open, phoneUrl, KEY_BYTES, SESSION_MS, MAX_ATTEMPTS } from './phonelink.js';

// shell: window.TvShell, or undefined in a desktop browser (no QR then).
// submit(login, password) → Promise of 'ok' | 'wrong' | 'blocked' | 'offline' | 'busy'.
// isBusy() → true while another login runs. onChange({ url, status }) redraws the QR column.
export const RETRY_MS = 30000; // how soon to look for a LAN address again

export function createPhoneLogin({ shell, nacl, submit, isBusy, onChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let key = null; // Uint8Array of the running session; null when stopped
  let link = null; // { host, port, session } of the running session
  let status = 'waiting';
  let attempts = 0;
  let used = new Set(); // nonces already received in this session
  let timer = null;
  let generation = 0; // a late result of an older session is dropped

  const OUTCOMES = ['ok', 'wrong', 'blocked', 'offline', 'busy'];

  const emit = () => onChange({ url: key ? phoneUrl(link, key) : null, status });

  function report(next, gen) {
    if (gen !== generation) return;
    status = next;
    if (shell) shell.phoneLoginResult(next); // also after a graceful stop: the phone still reads it
    emit();
  }

  // A new session: new key, new session id from the shell (same server), new QR; no QR without a LAN address.
  function start() {
    clearTimer(timer);
    timer = null;
    generation += 1; // a rotation while a submission is in flight drops that submission's result (the phone then sees the session gone). This is deliberate.
    key = null;
    link = null;
    status = 'waiting';
    attempts = 0;
    used = new Set();
    let info = null;
    try {
      info = shell ? JSON.parse(String(shell.phoneLoginStart()) || 'null') : null;
    } catch {
      info = null;
    }
    if (info && info.host && info.port && info.session) {
      link = { host: String(info.host), port: Number(info.port), session: String(info.session) };
      key = nacl.randomBytes(KEY_BYTES);
      timer = setTimer(start, SESSION_MS);
    } else if (shell) {
      timer = setTimer(start, RETRY_MS); // no LAN address (yet): look again; stop() clears this, so it runs only while the login screen is shown
    } // no shell at all (desktop browser): nothing to retry
    emit();
  }

  // graceful: the shell's server still answers the phone's status for a while (after a login).
  function stop({ graceful = false } = {}) {
    clearTimer(timer);
    timer = null;
    key = null;
    link = null;
    if (shell) shell.phoneLoginStop(Boolean(graceful));
  }

  async function receive(nonce, cipher) {
    if (!key) return;
    const gen = generation;
    attempts += 1;
    const data = used.has(nonce) ? null : open(nacl, key, nonce, cipher);
    used.add(nonce);
    let next;
    if (!data) next = 'stale';
    else if (isBusy()) next = 'busy';
    else {
      report('pending', gen);
      try {
        next = await submit(data.login, data.password);
      } catch {
        next = 'offline'; // a failing submission must not leave the shell 'pending'
      }
      if (!OUTCOMES.includes(next)) next = 'offline';
    }
    report(next, gen);
    if (next !== 'ok' && attempts >= MAX_ATTEMPTS && gen === generation && key) start();
  }

  return {
    start,
    stop,
    receive,
    // For scripts/phone-smoke.mjs: where the server listens; never the key.
    info: () => (link ? { ...link } : null),
  };
}
