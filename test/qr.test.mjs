import test from 'node:test';
import assert from 'node:assert/strict';
import { qrSvg, QUIET } from '../web/js/ui/qr.js';
import { qrcode } from '../web/vendor/qrcode.mjs';

const LONGEST = `http://192.168.100.100:65535/s/${'0'.repeat(32)}/#${'A'.repeat(43)}`;

function reference(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

test('every dark module is drawn, inside a quiet zone of 4 modules', () => {
  const qr = reference(LONGEST);
  const n = qr.getModuleCount();
  const svg = qrSvg(LONGEST);
  assert.equal(QUIET, 4);
  assert.match(svg, new RegExp(`^<svg [^>]*viewBox="0 0 ${n + 8} ${n + 8}"`));
  const cells = [...svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => [Number(m[1]), Number(m[2])]);
  let dark = 0;
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) dark += 1;
  assert.equal(cells.length, dark);
  assert.ok(cells.every(([x, y]) => x >= QUIET && y >= QUIET && x < n + QUIET && y < n + QUIET));
  assert.ok(cells.every(([x, y]) => qr.isDark(y - QUIET, x - QUIET)));
});

test('the longest phone address fits a version 7 code (45 modules)', () => {
  assert.ok(reference(LONGEST).getModuleCount() <= 45);
});

test('black modules on white, sharp edges, labelled for screen readers', () => {
  const svg = qrSvg('http://192.168.1.30:1/s/a/#b');
  assert.match(svg, /<rect width="\d+" height="\d+" fill="#fff"\/>/);
  assert.match(svg, /<path d="[^"]+" fill="#000"\/>/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /aria-label="Kod QR do logowania telefonem"/);
  assert.equal(svg, qrSvg('http://192.168.1.30:1/s/a/#b'));
});
