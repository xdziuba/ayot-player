// Keys and timers of the watch screen: zapping, programme details, channel numbers, the previous channel.
import { stepIn, idByNumber } from '../filters.js';
import { timer, showBanner, commitZap, switchTo, openChannels, goPrevious, openGrid } from './common.js';
import { openOptions } from './menus.js';
import { onArchiveKey } from './archive.js';
import { onRadioKey } from './radio.js';

export const ZAP_DELAY_MS = 600;
export const DIGITS_MS = 2000;
export const MAX_DIGITS = 4;
const isDigit = (key) => /^[0-9]$/.test(key);

export function onWatchKey(s, key, fx) {
  if (isDigit(key)) {
    if (s.digits.length < MAX_DIGITS) s.digits += key;
    fx.push(timer('digits', DIGITS_MS));
    return;
  }
  if (s.digits) {
    // OK switches at once; Back only clears the number; any other key clears it and does its own job.
    if (key === 'ok') {
      commitDigits(s, fx);
      return;
    }
    s.digits = '';
    if (key === 'back') return;
  }
  if (s.radio) {
    onRadioKey(s, key, fx);
    return;
  }
  if (s.archive && onArchiveKey(s, key, fx)) return;
  switch (key) {
    case 'up':
    case 'down':
      s.pendingId = stepIn(s.channelIds, s.catalog, s.pendingId ?? s.currentId, key === 'up' ? 1 : -1);
      showBanner(s, fx, false);
      fx.push(timer('zap', ZAP_DELAY_MS));
      break;
    case 'left':
    case 'right':
    case 'info':
      showBanner(s, fx, true);
      break;
    case 'ok':
      openChannels(s, fx);
      break;
    case 'guide':
      commitZap(s, fx);
      openGrid(s, fx);
      break;
    case 'last':
      goPrevious(s, fx);
      break;
    case 'audio':
      fx.push({ type: 'cycleAudio', dir: 1 });
      break;
    case 'okLong':
    case 'menu':
      openOptions(s, fx);
      break;
    default:
      break;
  }
}

// The typed number among all visible channels (the rail's filter does not apply).
function commitDigits(s, fx) {
  const number = s.digits;
  s.digits = '';
  const id = idByNumber(s.catalog, number, s.hideHomeOnly);
  if (id === null) {
    fx.push({ type: 'toast', text: `Brak kanału ${number}`, ms: 3000 });
    return;
  }
  switchTo(s, id, fx);
}

export function onWatchTimer(s, name, fx) {
  switch (name) {
    case 'zap':
      if (s.pendingId === null) break; // already committed by OK, a switch or logout
      commitZap(s, fx);
      showBanner(s, fx, false);
      break;
    case 'banner':
      if (s.pendingId === null && !s.archivePaused) s.banner = false; // a paused archive keeps its position on screen
      break;
    case 'digits':
      if (s.digits) commitDigits(s, fx);
      break;
    default:
      break;
  }
}
