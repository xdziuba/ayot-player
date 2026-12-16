import test from 'node:test';
import assert from 'node:assert/strict';
import { mountLogin, phoneStatusText, LOGIN_BLOCKED } from '../web/js/ui/login.js';

// Just enough DOM for mountLogin: the root hands out one fake element per selector.
function fakeRoot() {
  const make = () => {
    const listeners = {};
    return {
      value: '', textContent: '', disabled: false,
      addEventListener(name, f) { listeners[name] = f; },
      fire(name, ev) { return listeners[name](ev); },
      focus() { globalThis.document.activeElement = this; },
      contains: () => true,
    };
  };
  const parts = new Map();
  return {
    hidden: false,
    set innerHTML(html) { this.html = html; },
    querySelector(sel) {
      if (!parts.has(sel)) parts.set(sel, make());
      return parts.get(sel);
    },
  };
}

async function submit(root, user, password) {
  root.querySelector('#login-user').value = user;
  root.querySelector('#login-pass').value = password;
  await root.querySelector('form').fire('submit', { preventDefault() {} });
}

test('the password is cleared after a successful login', async () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const seen = [];
  mountLogin(root, async (user, password) => { seen.push([user, password]); });
  await submit(root, ' jan@example.com ', 'secret');
  assert.deepEqual(seen, [['jan@example.com', 'secret']]);
  assert.equal(root.querySelector('#login-pass').value, '');
  assert.equal(root.querySelector('#login-user').value, ' jan@example.com ');
});

test('both fields stay filled after a failed login', async () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  mountLogin(root, async () => { throw new Error('Nieprawidłowy login lub hasło'); });
  await submit(root, 'jan@example.com', 'wrong');
  assert.equal(root.querySelector('#login-pass').value, 'wrong');
  assert.equal(root.querySelector('#login-user').value, 'jan@example.com');
  assert.equal(root.querySelector('.login-error').textContent, 'Nieprawidłowy login lub hasło');
});

test('hiding the login screen clears the password', async () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const screen = mountLogin(root, async () => { throw new Error('x'); });
  await submit(root, 'jan@example.com', 'wrong');
  screen.hide();
  assert.equal(root.querySelector('#login-pass').value, '');
});

const PHONE_URL = `http://192.168.1.30:41234/s/ab/#${'A'.repeat(43)}`;

test('the login screen has the QR column and the remote form', () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  mountLogin(root, async () => {});
  for (const text of ['Zaloguj telefonem', 'Zeskanuj kod aparatem telefonu', 'Wpisz e-mail i hasło na telefonie',
    'Telefon musi być w tej samej sieci co telewizor', 'albo zaloguj pilotem', 'login-qr', 'login-user']) {
    assert.ok(root.html.includes(text), text);
  }
});

test('a phone address shows the QR column with an SVG code', () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const view = mountLogin(root, async () => {});
  view.setPhone({ url: PHONE_URL, status: 'waiting' });
  assert.equal(root.querySelector('.login-phone').hidden, false);
  assert.equal(root.querySelector('.login-or').hidden, false);
  assert.match(root.querySelector('.login-qr').innerHTML, /^<svg /);
  assert.equal(root.querySelector('.login-phone-status').textContent, '');
});

test('without a phone address the remote form stays alone', () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const view = mountLogin(root, async () => {});
  view.setPhone({ url: PHONE_URL, status: 'waiting' });
  view.setPhone({ url: null, status: 'waiting' });
  assert.equal(root.querySelector('.login-phone').hidden, true);
  assert.equal(root.querySelector('.login-or').hidden, true);
  assert.equal(root.querySelector('.login-qr').innerHTML, '');
});

test('the QR code is drawn again only for a new address', () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const view = mountLogin(root, async () => {});
  view.setPhone({ url: PHONE_URL, status: 'waiting' });
  root.querySelector('.login-qr').innerHTML = 'kept';
  view.setPhone({ url: PHONE_URL, status: 'pending' });
  assert.equal(root.querySelector('.login-qr').innerHTML, 'kept');
  assert.equal(root.querySelector('.login-phone-status').textContent, 'Logowanie z telefonu…');
});

test('phone states under the QR code', () => {
  assert.equal(phoneStatusText('waiting'), '');
  assert.equal(phoneStatusText('pending'), 'Logowanie z telefonu…');
  assert.equal(phoneStatusText('wrong'), 'Nieprawidłowy login lub hasło (telefon)');
  assert.equal(phoneStatusText('blocked'), LOGIN_BLOCKED);
  assert.equal(phoneStatusText('offline'), 'Brak połączenia');
  assert.equal(phoneStatusText('ok'), '');
  assert.equal(phoneStatusText('busy'), '');
  assert.equal(phoneStatusText('stale'), '');
  assert.equal(LOGIN_BLOCKED, 'Logowanie chwilowo zablokowane przez operatora (zbyt wiele prób). Odczekaj kilkanaście minut.');
});

test('showing the screen focuses the button, not a field (a field opens the TV keyboard over the QR)', () => {
  globalThis.document = { activeElement: null };
  const root = fakeRoot();
  const view = mountLogin(root, async () => {});
  view.show();
  assert.equal(globalThis.document.activeElement, root.querySelector('button'));
});
