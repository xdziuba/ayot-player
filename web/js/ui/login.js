import { qrSvg } from './qr.js';
import { OFFLINE_MESSAGE } from '../recovery.js';

export const LOGIN_BLOCKED = 'Logowanie chwilowo zablokowane przez operatora (zbyt wiele prób). Odczekaj kilkanaście minut.';
export const WRONG_LOGIN = 'Nieprawidłowy login lub hasło';

// The line under the QR code for a state of logging in from a phone.
export function phoneStatusText(status) {
  switch (status) {
    case 'pending': return 'Logowanie z telefonu…';
    case 'wrong': return `${WRONG_LOGIN} (telefon)`;
    case 'blocked': return LOGIN_BLOCKED;
    case 'offline': return OFFLINE_MESSAGE;
    default: return '';
  }
}

// Login screen: a QR column for a phone (when the shell serves one) and the remote form. Up/Down move between fields; OK on a field opens the system keyboard (native behaviour).
export function mountLogin(root, onSubmit) {
  root.innerHTML = `
    <div class="login-layout">
      <section class="login-phone" hidden>
        <h2>Zaloguj telefonem</h2>
        <div class="login-qr"></div>
        <ol>
          <li>Zeskanuj kod aparatem telefonu</li>
          <li>Wpisz e-mail i hasło na telefonie</li>
        </ol>
        <p class="login-hint">Telefon musi być w tej samej sieci co telewizor</p>
        <p class="login-phone-status" role="status"></p>
      </section>
      <form class="login" autocomplete="on">
        <h1>Ayot Player</h1>
        <p>Zaloguj się kontem eBOA</p>
        <h2 class="login-or" hidden>albo zaloguj pilotem</h2>
        <input id="login-user" autocomplete="username" placeholder="Login (e-mail)">
        <input id="login-pass" type="password" autocomplete="current-password" placeholder="Hasło">
        <button type="submit">Zaloguj</button>
        <p class="login-error" role="alert"></p>
      </form>
    </div>`;
  const form = root.querySelector('form');
  const user = root.querySelector('#login-user');
  const pass = root.querySelector('#login-pass');
  const button = root.querySelector('button');
  const error = root.querySelector('.login-error');
  const phone = root.querySelector('.login-phone');
  const qr = root.querySelector('.login-qr');
  const or = root.querySelector('.login-or');
  const phoneStatus = root.querySelector('.login-phone-status');
  let shownUrl = null; // the address the QR code shows now
  const fields = [user, pass, button];
  let busy = false;

  form.addEventListener('keydown', (e) => {
    const i = fields.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' && i >= 0 && i < fields.length - 1) { fields[i + 1].focus(); e.preventDefault(); }
    if (e.key === 'ArrowUp' && i > 0) { fields[i - 1].focus(); e.preventDefault(); }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!user.value.trim()) { user.focus(); return; }
    if (!pass.value) { pass.focus(); return; }
    busy = true;
    button.disabled = true;
    error.textContent = 'Logowanie…';
    try {
      await onSubmit(user.value.trim(), pass.value);
      pass.value = ''; // kept after a failed attempt (spec), not after a successful one
      error.textContent = '';
    } catch (err) {
      error.textContent = err.message;
    } finally {
      busy = false;
      button.disabled = false;
      if (!root.hidden && !form.contains(document.activeElement)) button.focus();
    }
  });

  return {
    show(message = '') {
      root.hidden = false;
      error.textContent = message;
      button.focus(); // not a field: a focused field opens the TV keyboard over the QR; OK on the button leads to the empty field
    },
    hide() {
      root.hidden = true;
      pass.value = ''; // a wrong password must not wait in the hidden form
    },
    // The QR column: shown for a phone address, hidden (the remote form alone) for url null.
    setPhone({ url, status }) {
      phone.hidden = !url;
      or.hidden = !url;
      if (url !== shownUrl) {
        qr.innerHTML = url ? qrSvg(url) : '';
        shownUrl = url;
      }
      phoneStatus.textContent = phoneStatusText(status);
    },
  };
}
