import test from 'node:test';
import assert from 'node:assert/strict';
import { keyFromHash, verdict, follow, timedFetch, TEXT, POLL_MS, POLL_LIMIT_MS, REQUEST_MS } from '../web/phone/phone.js';

test('the key comes from the address after #', () => {
  assert.deepEqual(keyFromHash(`#${'A'.repeat(43)}`), new Uint8Array(32));
  assert.deepEqual(keyFromHash('A'.repeat(43)), new Uint8Array(32));
  assert.equal(keyFromHash(''), null);
  assert.equal(keyFromHash(undefined), null);
  assert.equal(keyFromHash('#abc'), null);
  assert.equal(keyFromHash(`#${'A'.repeat(44)}`), null);
  assert.equal(keyFromHash('#not+base64/'), null);
});

test('what each answer of the TV means', () => {
  assert.deepEqual(verdict(202, 'pending'), { state: 'pending', done: false });
  assert.deepEqual(verdict(200, 'pending'), { state: 'pending', done: false });
  assert.deepEqual(verdict(200, 'waiting'), { state: 'pending', done: false });
  for (const s of ['ok', 'wrong', 'blocked', 'offline', 'busy', 'stale']) assert.deepEqual(verdict(200, s), { state: s, done: true });
  assert.deepEqual(verdict(404, null), { state: 'stale', done: true });
  assert.deepEqual(verdict(410, null), { state: 'stale', done: true });
  assert.deepEqual(verdict(409, null), { state: 'busy', done: true });
  assert.deepEqual(verdict(413, null), { state: 'tooLong', done: true });
  assert.deepEqual(verdict(400, null), { state: 'network', done: true });
  assert.deepEqual(verdict(500, null), { state: 'network', done: true });
  assert.deepEqual(verdict(200, 'nonsense'), { state: 'network', done: true });
});

test('every state the phone can end in has a text', () => {
  for (const s of ['pending', 'ok', 'wrong', 'blocked', 'offline', 'busy', 'stale', 'network', 'timeout', 'noKey', 'tooLong']) {
    assert.equal(typeof TEXT[s], 'string');
    assert.ok(TEXT[s].length > 0);
  }
  assert.equal(TEXT.ok, 'Zalogowano. Dokończ na telewizorze.');
  assert.equal(POLL_MS, 1000);
  assert.equal(POLL_LIMIT_MS, 60000);
});

// A fake fetch answering from a list; records what was asked.
function fakeFetch(answers) {
  const asked = [];
  const fn = async (url, init = {}) => {
    asked.push({ url, method: init.method || 'GET', body: init.body });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return { status: next.status, json: async () => next.json };
  };
  return { fn, asked };
}
const clock = () => {
  let t = 0;
  return { now: () => t, wait: async (ms) => { t += ms; } };
};

test('follow posts the sealed login and polls until the TV settles', async () => {
  const f = fakeFetch([{ status: 202 }, { status: 200, json: { state: 'pending' } }, { status: 200, json: { state: 'ok' } }]);
  const state = await follow(f.fn, { nonce: 'N'.repeat(32), cipher: 'C'.repeat(20) }, clock());
  assert.equal(state, 'ok');
  assert.deepEqual(f.asked[0], { url: 'login', method: 'POST', body: `${'N'.repeat(32)}.${'C'.repeat(20)}` });
  assert.deepEqual(f.asked.slice(1).map((a) => a.url), ['status', 'status']);
});

test('follow ends on the first answer that settles', async () => {
  assert.equal(await follow(fakeFetch([{ status: 404 }]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'stale');
  assert.equal(await follow(fakeFetch([{ status: 409 }]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'busy');
  assert.equal(await follow(fakeFetch([new Error('down')]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'network');
  assert.equal(await follow(fakeFetch([{ status: 202 }, { status: 404 }]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'stale');
  assert.equal(await follow(fakeFetch([{ status: 202 }, new Error('gone')]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'network');
  assert.equal(await follow(fakeFetch([{ status: 202 }, { status: 200, json: { state: 'wrong' } }]).fn, { nonce: 'n', cipher: 'c' }, clock()), 'wrong');
});

test('timedFetch aborts a request that never settles', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  await assert.rejects(timedFetch(hang, 20)('login', {}), /aborted/);
  assert.equal(REQUEST_MS, 10000);
});

test('timedFetch passes a quick answer through with a signal', async () => {
  const quick = async (url, init) => ({ status: 200, url, aborted: init.signal.aborted });
  const res = await timedFetch(quick, 1000)('status', { cache: 'no-store' });
  assert.deepEqual(res, { status: 200, url: 'status', aborted: false });
});

test('follow gives up after 60 s of pending', async () => {
  const answers = [{ status: 202 }];
  for (let i = 0; i < 100; i += 1) answers.push({ status: 200, json: { state: 'pending' } });
  const f = fakeFetch(answers);
  assert.equal(await follow(f.fn, { nonce: 'n', cipher: 'c' }, clock()), 'timeout');
  assert.equal(f.asked.length - 1, 60);
});
