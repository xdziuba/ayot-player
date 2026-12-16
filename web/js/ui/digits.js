import { MAX_DIGITS } from '../nav/watch.js';

// '42' → '4 2 _': the digits typed so far and a place for the next one.
export function digitsHtml(digits) {
  const cells = String(digits || '').split('');
  if (cells.length < MAX_DIGITS) cells.push('_');
  return cells.join(' ');
}
