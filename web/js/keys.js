// Remote keys for the reducer. OK acts on release, so that holding it can mean something else: the first
// auto-repeat of a held OK (Android sends it after about 500 ms) is 'okLong', and that press then gives no 'ok'.
import { keyFromEvent } from './nav.js';

const isDigit = (key) => /^[0-9]$/.test(key);

// Some WebViews (113 on Android 14) report a remote's auto-repeat with repeat=false: a keydown of a key that is
// still down (no keyup since its last keydown, which came less than REPEAT_GAP_MS ago) is a repeat as well.
export const REPEAT_GAP_MS = 1000;

export function createKeyReader() {
  let okHeld = false; // an OK press whose first keydown this reader saw
  let longSent = false;
  const downAt = new Map(); // key -> timeStamp of its last keydown, until its keyup
  return {
    down(e) {
      const key = keyFromEvent(e);
      if (key === null) return null;
      const last = downAt.get(key);
      const repeat = Boolean(e.repeat) || (last !== undefined && e.timeStamp - last < REPEAT_GAP_MS);
      downAt.set(key, e.timeStamp);
      if (repeat && isDigit(key)) return null;
      if (key !== 'ok') return key;
      if (!repeat) {
        okHeld = true;
        longSent = false;
        return null;
      }
      if (!okHeld || longSent) return null;
      longSent = true;
      return 'okLong';
    },
    up(e) {
      const key = keyFromEvent(e);
      downAt.delete(key);
      if (key !== 'ok') return null;
      const press = okHeld && !longSent;
      okHeld = false;
      longSent = false;
      return press ? 'ok' : null;
    },
    reset() {
      okHeld = false;
      longSent = false;
      downAt.clear();
    },
  };
}

// While isLogin() the login form handles its own keys; only Back (Escape off the box) goes on.
export function listenKeys(target, { isLogin, onKey }) {
  const reader = createKeyReader();
  target.addEventListener('keydown', (e) => {
    if (isLogin()) {
      reader.reset();
      if (keyFromEvent(e) === 'back') {
        e.preventDefault();
        onKey('back');
      }
      return;
    }
    if (keyFromEvent(e)) e.preventDefault();
    const key = reader.down(e);
    if (key) onKey(key);
  });
  target.addEventListener('keyup', (e) => {
    if (isLogin()) {
      reader.reset();
      return;
    }
    const key = reader.up(e);
    if (key) {
      e.preventDefault();
      onKey(key);
    }
  });
}
