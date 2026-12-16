import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createPhoneLogin, RETRY_MS } from '../web/js/phoneLogin.js';
import { b64url, seal, SESSION_MS } from '../web/js/phonelink.js';

// The repo is "type": "module", so nacl.js loads as ESM: no `module`, it assigns window-style `self.nacl`.
globalThis.self ??= globalThis;
createRequire(import.meta.url)('../web/vendor/nacl.js');
const nacl = globalThis.nacl;

function setup({ address = '192.168.1.30', shell: withShell = true, busy = false, result = 'ok' } = {}) {
  const calls = [];
  let sessions = 0;
  const shell = withShell ? {
    phoneLoginStart() {
      sessions += 1;
      calls.push('start');
      return ctx.address ? JSON.stringify({ host: ctx.address, port: 41234, session: `s${sessions}` }) : '';
    },
    phoneLoginResult(state) { calls.push(`result:${state}`); },
    phoneLoginStop(graceful) { calls.push(`stop:${graceful}`); },
  } : undefined;
  const timers = [];
  const views = [];
  const submitted = [];
  const ctx = { calls, timers, views, submitted, address };
  ctx.phone = createPhoneLogin({
    shell,
    nacl,
    isBusy: () => busy,
    submit: async (login, password) => {
      submitted.push([login, password]);
      return typeof result === 'function' ? result(ctx) : result;
    },
    onChange: (view) => views.push(view),
    setTimer: (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length - 1; },
    clearTimer: (id) => { if (id !== null && timers[id]) timers[id].live = false; },
  });
  ctx.last = () => views[views.length - 1];
  ctx.key = () => b64url.decode(ctx.last().url.split('#')[1]);
  ctx.sealed = (login = 'jan@example.com', password = 'tajne') => seal(nacl, ctx.key(), { login, password });
  return ctx;
}

test('start shows a QR address with the session and a 32-byte key', () => {
  const t = setup();
  t.phone.start();
  assert.match(t.last().url, /^http:\/\/192\.168\.1\.30:41234\/s\/s1\/#[A-Za-z0-9_-]{43}$/);
  assert.equal(t.last().status, 'waiting');
  assert.equal(t.key().length, 32);
  assert.equal(t.timers[0].ms, SESSION_MS);
});

test('without a shell (desktop) there is no QR and no timer', () => {
  const t = setup({ shell: false });
  t.phone.start();
  assert.equal(t.last().url, null);
  assert.equal(t.timers.length, 0);
});

test('without a LAN address there is no QR, but a retry is scheduled for 30 s', () => {
  const t = setup({ address: '' });
  const starts = () => t.calls.filter((c) => c === 'start').length;
  t.phone.start();
  assert.equal(t.last().url, null);
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0].ms, 30000);
  assert.equal(RETRY_MS, 30000);
  assert.equal(starts(), 1);
  t.timers[0].fn(); // still no address: asks again and schedules another retry
  assert.equal(starts(), 2);
  assert.equal(t.last().url, null);
  assert.equal(t.timers[1].ms, RETRY_MS);
});

test('the retry shows the QR once the shell returns an address, then the 10-minute timer runs', () => {
  const t = setup({ address: '' });
  t.phone.start();
  t.address = '192.168.1.30';
  t.timers[0].fn();
  assert.notEqual(t.last().url, null);
  assert.equal(t.timers[1].ms, SESSION_MS);
});

test('stop clears the retry', () => {
  const t = setup({ address: '' });
  t.phone.start();
  assert.equal(t.timers[0].live, true);
  t.phone.stop();
  assert.equal(t.timers[0].live, false);
});

test('without the shell (desktop browser) there is no QR', () => {
  const t = setup({ shell: false });
  t.phone.start();
  assert.equal(t.last().url, null);
});

test('a sealed login is submitted and its result reported', async () => {
  const t = setup();
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  assert.deepEqual(t.submitted, [['jan@example.com', 'tajne']]);
  assert.deepEqual(t.calls.filter((c) => c.startsWith('result:')), ['result:pending', 'result:ok']);
  assert.equal(t.last().status, 'ok');
});

test('a replayed nonce is stale and not submitted again', async () => {
  const t = setup({ result: 'wrong' });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  await t.phone.receive(nonce, cipher);
  assert.equal(t.submitted.length, 1);
  assert.equal(t.last().status, 'stale');
  assert.equal(t.calls[t.calls.length - 1], 'result:stale');
});

test('a message sealed with another key is stale', async () => {
  const t = setup();
  t.phone.start();
  const other = seal(nacl, nacl.randomBytes(32), { login: 'a', password: 'b' });
  await t.phone.receive(other.nonce, other.cipher);
  assert.equal(t.submitted.length, 0);
  assert.equal(t.last().status, 'stale');
});

test('a phone login while another login runs is busy', async () => {
  const t = setup({ busy: true });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  assert.equal(t.submitted.length, 0);
  assert.equal(t.last().status, 'busy');
});

test('wrong, blocked and offline results are reported as they are', async () => {
  for (const result of ['wrong', 'blocked', 'offline']) {
    const t = setup({ result });
    t.phone.start();
    const { nonce, cipher } = t.sealed();
    await t.phone.receive(nonce, cipher);
    assert.equal(t.last().status, result);
    assert.equal(t.calls[t.calls.length - 1], `result:${result}`);
  }
});

test('five failed attempts start a new session', async () => {
  const t = setup({ result: 'wrong' });
  t.phone.start();
  const firstKey = t.key();
  for (let i = 0; i < 5; i += 1) {
    const { nonce, cipher } = seal(nacl, firstKey, { login: 'a', password: `p${i}` });
    await t.phone.receive(nonce, cipher);
  }
  assert.equal(t.calls.filter((c) => c === 'start').length, 2);
  assert.match(t.last().url, /\/s\/s2\//);
  assert.equal(t.last().status, 'waiting');
  assert.notDeepEqual(t.key(), firstKey);
});

test('four failed attempts keep the session', async () => {
  const t = setup({ result: 'wrong' });
  t.phone.start();
  for (let i = 0; i < 4; i += 1) {
    const { nonce, cipher } = t.sealed('a', `p${i}`);
    await t.phone.receive(nonce, cipher);
  }
  assert.equal(t.calls.filter((c) => c === 'start').length, 1);
});

test('ten minutes without a login start a new session', () => {
  const t = setup();
  t.phone.start();
  t.timers[0].fn();
  assert.match(t.last().url, /\/s\/s2\//);
  assert.equal(t.timers[0].live, false);
  assert.equal(t.timers[1].ms, SESSION_MS);
});

test('stop forgets the key and stops the server; a later message is ignored', async () => {
  const t = setup();
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  t.phone.stop();
  assert.equal(t.calls[t.calls.length - 1], 'stop:false');
  assert.equal(t.timers[0].live, false);
  await t.phone.receive(nonce, cipher);
  assert.equal(t.submitted.length, 0);
  assert.equal(t.phone.info(), null);
});

test('the result still reaches the shell after a graceful stop during the login', async () => {
  const t = setup({ result: (ctx) => { ctx.phone.stop({ graceful: true }); return 'ok'; } });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  const tail = t.calls.slice(-2);
  assert.deepEqual(tail, ['stop:true', 'result:ok']);
});

test('a result of an older session is dropped', async () => {
  const t = setup({ result: (ctx) => { ctx.phone.start(); return 'wrong'; } });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  assert.ok(!t.calls.includes('result:wrong'));
  assert.equal(t.last().status, 'waiting');
});

test('info gives where the server listens, never the key', () => {
  const t = setup();
  t.phone.start();
  assert.deepEqual(t.phone.info(), { host: '192.168.1.30', port: 41234, session: 's1' });
});

test('a submit that throws reports offline after pending, and receive resolves', async () => {
  const t = setup({ result: () => { throw new Error('network'); } });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  assert.deepEqual(t.calls.filter((c) => c.startsWith('result:')), ['result:pending', 'result:offline']);
  assert.equal(t.last().status, 'offline');
});

test('an unknown submit result is reported as offline', async () => {
  const t = setup({ result: 'bogus' });
  t.phone.start();
  const { nonce, cipher } = t.sealed();
  await t.phone.receive(nonce, cipher);
  assert.equal(t.calls[t.calls.length - 1], 'result:offline');
});

test('five stale submissions rotate the session like five wrong passwords', async () => {
  const t = setup();
  t.phone.start();
  for (let i = 0; i < 5; i += 1) {
    const other = seal(nacl, nacl.randomBytes(32), { login: 'a', password: 'b' });
    await t.phone.receive(other.nonce, other.cipher);
  }
  assert.equal(t.submitted.length, 0);
  assert.equal(t.calls.filter((c) => c === 'start').length, 2);
  assert.match(t.last().url, /\/s\/s2\//);
});

test('a 5th attempt that succeeds does not rotate the session', async () => {
  let n = 0;
  const t = setup({ result: () => { n += 1; return n === 5 ? 'ok' : 'wrong'; } });
  t.phone.start();
  const key = t.key();
  for (let i = 0; i < 5; i += 1) {
    const { nonce, cipher } = t.sealed('a', `p${i}`);
    await t.phone.receive(nonce, cipher);
  }
  assert.equal(t.calls.filter((c) => c === 'start').length, 1);
  assert.deepEqual(t.key(), key);
  assert.equal(t.last().status, 'ok');
});
