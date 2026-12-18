import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { icon, keyChip, keyHint, ICONS } from '../web/js/ui/icons.js';

test('icons: every one is an SVG path in the text colour; an unknown name throws', () => {
  assert.ok(ICONS.length >= 25);
  for (const name of ICONS) assert.match(icon(name), new RegExp(`^<svg class="i i-${name}" viewBox="0 0 256 256" aria-hidden="true"><path d="M[^"]+"></path></svg>$`));
  assert.match(icon('star', 'big'), /class="i i-star big"/);
  assert.throws(() => icon('nope'), /icon: nope/);
});

test('key chips: OK in letters, arrows and Back as icons, then the label', () => {
  assert.equal(keyChip('ok'), '<span class="key">OK</span>');
  assert.match(keyChip('left'), /^<span class="key"><svg class="i i-left"/);
  assert.match(keyChip('back'), /i-back/);
  const h = keyHint(['left', 'right'], '30 s & więcej');
  assert.match(h, /^<span class="kh"><span class="key"><svg class="i i-left".*<span class="key"><svg class="i i-right".*<span>30 s &amp; więcej<\/span><\/span>$/);
});

// The UI draws icons, not emoji or text arrows (they render in another font, at another size).
const FORBIDDEN = /[★⌂▶⏸↺♪◄►▲▼‹›]/;
test('the views and the stylesheet carry no emoji or text arrows', { todo: 'until every view uses icons' }, () => {
  const files = readdirSync(new URL('../web/js/ui/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `web/js/ui/${f}`).concat('web/css/app.css');
  for (const f of files) {
    const code = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    assert.doesNotMatch(code, FORBIDDEN, f);
  }
});
