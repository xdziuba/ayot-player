// The sleep timer: off → 30 → 60 → 90 → 120 min, from the options window. A minute before the end a window
// warns; any key keeps watching (and turns the timer off), otherwise the app closes.
import { timer } from './common.js';

export const SLEEP_STEPS = [0, 30, 60, 90, 120];
export const SLEEP_WARNING_MS = 60 * 1000;

export function cycleSleep(s, dir, fx) {
  const i = Math.max(0, SLEEP_STEPS.indexOf(s.sleepMinutes));
  s.sleepMinutes = SLEEP_STEPS[(i + dir + SLEEP_STEPS.length) % SLEEP_STEPS.length];
  // A pending timer of an earlier choice is replaced by this one, or ignored when it fires with the timer off.
  if (s.sleepMinutes) fx.push(timer('sleep', s.sleepMinutes * 60 * 1000 - SLEEP_WARNING_MS));
  fx.push({ type: 'toast', text: s.sleepMinutes ? `Wyłączenie za ${s.sleepMinutes} min` : 'Wyłącznik czasowy wyłączony' });
}

export function onSleepTimer(s, name, fx) {
  if (!s.sleepMinutes || s.screen !== 'watch') return;
  if (name === 'sleep') {
    s.overlay = 'sleep';
    s.digits = '';
    s.banner = false;
    fx.push(timer('sleepExit', SLEEP_WARNING_MS));
  } else if (name === 'sleepExit' && s.overlay === 'sleep') {
    fx.push({ type: 'exit' });
  }
}

export function onSleepKey(s, fx) {
  s.sleepMinutes = 0;
  s.overlay = null;
  fx.push({ type: 'toast', text: 'Wyłącznik czasowy wyłączony' });
}
