// The phone page: seals the e-mail and password with the key from the QR code, sends them to the TV and follows
// the TV's answer. The key never leaves the phone: it rides after '#' and is removed from the address at once.
import { b64url, seal, KEY_BYTES } from './phonelink.js';

export const POLL_MS = 1000;
export const POLL_LIMIT_MS = 60000;
export const REQUEST_MS = 10000;
export const TEXT = {
  noKey: 'Otwórz tę stronę, skanując kod QR z telewizora.',
  pending: 'Logowanie…',
  ok: 'Zalogowano. Dokończ na telewizorze.',
  wrong: 'Nieprawidłowy login lub hasło',
  blocked: 'Logowanie chwilowo zablokowane przez operatora (zbyt wiele prób). Odczekaj kilkanaście minut.',
  offline: 'Telewizor nie może połączyć się z usługą. Spróbuj ponownie.',
  busy: 'Telewizor właśnie się loguje. Spróbuj za chwilę.',
  stale: 'Ten kod QR jest już nieaktualny. Zeskanuj nowy z telewizora.',
  network: 'Brak połączenia z telewizorem. Telefon musi być w tej samej sieci.',
  timeout: 'Telewizor nie odpowiada. Spróbuj ponownie.',
  tooLong: 'Login lub hasło są za długie.',
};
const FINAL = ['ok', 'wrong', 'blocked', 'offline', 'busy', 'stale'];

// The key from the address's '#…', or null.
export function keyFromHash(hash) {
  const key = b64url.decode(String(hash || '').replace(/^#/, ''));
  return key && key.length === KEY_BYTES ? key : null;
}

// What an answer of the TV means: { state, done }; done: stop asking and show TEXT[state].
export function verdict(httpStatus, state) {
  if (httpStatus === 404 || httpStatus === 410) return { state: 'stale', done: true };
  if (httpStatus === 409) return { state: 'busy', done: true };
  if (httpStatus === 413) return { state: 'tooLong', done: true };
  if (httpStatus !== 200 && httpStatus !== 202) return { state: 'network', done: true };
  if (state === 'pending' || state === 'waiting') return { state: 'pending', done: false };
  if (FINAL.includes(state)) return { state, done: true };
  return { state: 'network', done: true };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wraps fetchFn so that a request still unanswered after ms is aborted (rejects). AbortController, not
// AbortSignal.timeout, so that older phone browsers work.
export function timedFetch(fetchFn, ms) {
  return async (url, options = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetchFn(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

// Sends one sealed login and polls the TV until it settles; resolves to a key of TEXT.
export async function follow(fetchFn, { nonce, cipher }, { now = Date.now, wait = sleep } = {}) {
  let answer;
  try {
    const res = await fetchFn('login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `${nonce}.${cipher}` });
    answer = verdict(res.status, res.status === 202 ? 'pending' : null);
  } catch {
    return 'network';
  }
  const until = now() + POLL_LIMIT_MS;
  while (!answer.done) {
    if (now() >= until) return 'timeout';
    await wait(POLL_MS);
    try {
      const res = await fetchFn('status', { cache: 'no-store' });
      answer = verdict(res.status, res.status === 200 ? (await res.json()).state : null);
    } catch {
      return 'network';
    }
  }
  return answer.state;
}

function main() {
  const form = document.querySelector('form');
  const user = document.querySelector('#user');
  const pass = document.querySelector('#pass');
  const button = document.querySelector('button');
  const message = document.querySelector('.message');
  const key = keyFromHash(location.hash);
  history.replaceState(null, '', location.pathname); // the key leaves the address bar and the history
  if (!key) {
    message.textContent = TEXT.noKey;
    return;
  }
  form.hidden = false; // shipped hidden: usable only once the key is known
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!user.value.trim()) { user.focus(); return; }
    if (!pass.value) { pass.focus(); return; }
    let sealed;
    try {
      sealed = seal(window.nacl, key, { login: user.value.trim(), password: pass.value });
    } catch (err) {
      message.textContent = err instanceof RangeError ? TEXT.tooLong : TEXT.network;
      return;
    }
    busy = true;
    button.disabled = true;
    message.textContent = TEXT.pending;
    const state = await follow(timedFetch(window.fetch.bind(window), REQUEST_MS), sealed);
    message.textContent = TEXT[state];
    if (state === 'ok') {
      user.value = '';
      pass.value = '';
      form.hidden = true;
    }
    busy = false;
    button.disabled = false;
  });
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') main();
