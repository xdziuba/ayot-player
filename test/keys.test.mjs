import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyReader, listenKeys } from '../web/js/keys.js';

const ev = (key, repeat = false) => ({ key, repeat, prevented: false, preventDefault() { this.prevented = true; } });

test('arrows, digits and Back come from keydown; their keyup gives nothing', () => {
  const r = createKeyReader();
  assert.equal(r.down(ev('ArrowUp')), 'up');
  assert.equal(r.down(ev('ArrowUp', true)), 'up');
  assert.equal(r.down(ev('7')), '7');
  assert.equal(r.down(ev('7', true)), null);
  assert.equal(r.down(ev('Escape')), 'back');
  assert.equal(r.up(ev('ArrowUp')), null);
  assert.equal(r.down(ev('x')), null);
});

test('a short OK acts on release', () => {
  const r = createKeyReader();
  assert.equal(r.down(ev('Enter')), null);
  assert.equal(r.up(ev('Enter')), 'ok');
});

test('holding OK gives okLong once and its release gives nothing', () => {
  const r = createKeyReader();
  r.down(ev('Enter'));
  assert.equal(r.down(ev('Enter', true)), 'okLong');
  assert.equal(r.down(ev('Enter', true)), null);
  assert.equal(r.up(ev('Enter')), null);
  assert.equal(r.down(ev('Enter')), null);
  assert.equal(r.up(ev('Enter')), 'ok');
});

// WebView 113 (Android 14) reports a remote's auto-repeat as keydowns with repeat=false.
const at = (key, timeStamp) => ({ ...ev(key), timeStamp });

test('a second OK keydown before its keyup is the auto-repeat even when repeat is false', () => {
  const r = createKeyReader();
  assert.equal(r.down(at('Enter', 0)), null);
  assert.equal(r.down(at('Enter', 500)), 'okLong');
  assert.equal(r.down(at('Enter', 550)), null);
  assert.equal(r.up(at('Enter', 600)), null);
  assert.equal(r.down(at('Enter', 700)), null);
  assert.equal(r.up(at('Enter', 750)), 'ok');
});

test('an OK keydown long after a lost keyup is a new press', () => {
  const r = createKeyReader();
  r.down(at('Enter', 0));
  assert.equal(r.down(at('Enter', 5000)), null);
  assert.equal(r.up(at('Enter', 5100)), 'ok');
});

test('a held digit does not repeat even when repeat is false', () => {
  const r = createKeyReader();
  assert.equal(r.down(at('7', 0)), '7');
  assert.equal(r.down(at('7', 500)), null);
  r.up(at('7', 600));
  assert.equal(r.down(at('7', 700)), '7');
});

test('an OK pressed before the reader saw it gives nothing', () => {
  const r = createKeyReader();
  assert.equal(r.down(ev('Enter', true)), null);
  assert.equal(r.up(ev('Enter')), null);
});

function fakeTarget() {
  const handlers = {};
  return { handlers, addEventListener: (type, f) => { handlers[type] = f; } };
}

test('listenKeys passes the reader keys on and stops their default action', () => {
  const target = fakeTarget();
  const keys = [];
  listenKeys(target, { isLogin: () => false, onKey: (k) => keys.push(k) });
  const down = ev('ArrowDown');
  target.handlers.keydown(down);
  const enter = ev('Enter');
  target.handlers.keydown(enter);
  target.handlers.keyup(ev('Enter'));
  const other = ev('a');
  target.handlers.keydown(other);
  assert.deepEqual(keys, ['down', 'ok']);
  assert.equal(down.prevented, true);
  assert.equal(enter.prevented, true);
  assert.equal(other.prevented, false);
});

test('on the login screen only Back goes on, and an OK from the form never opens anything later', () => {
  const target = fakeTarget();
  const keys = [];
  let login = true;
  listenKeys(target, { isLogin: () => login, onKey: (k) => keys.push(k) });
  const enter = ev('Enter');
  target.handlers.keydown(enter);
  target.handlers.keydown(ev('ArrowDown'));
  target.handlers.keydown(ev('Escape'));
  assert.deepEqual(keys, ['back']);
  assert.equal(enter.prevented, false);
  login = false; // logged in while OK is still down
  target.handlers.keyup(ev('Enter'));
  assert.deepEqual(keys, ['back']);
});

test('a press the login screen swallowed the release of is forgotten', () => {
  const target = fakeTarget();
  const keys = [];
  let login = false;
  listenKeys(target, { isLogin: () => login, onKey: (k) => keys.push(k) });
  target.handlers.keydown(ev('Enter'));
  login = true;
  target.handlers.keyup(ev('Enter'));
  login = false;
  target.handlers.keyup(ev('Enter'));
  assert.deepEqual(keys, []);
});
