// Guards the formats agreed between the Java shell/server and the JS pages. The Java sources are read as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { seal, STATES, KEY_BYTES } from '../web/js/phonelink.js';

globalThis.self ??= globalThis;
createRequire(import.meta.url)('../web/vendor/nacl.js');
const nacl = globalThis.nacl;

const JAVA = 'android/src/io/github/xdziuba/tvplayer/';
const main = readFileSync(`${JAVA}MainActivity.java`, 'utf8');
const server = readFileSync(`${JAVA}LoginServer.java`, 'utf8');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

test('every extension under web/ that the page can load has a MIME type in AssetClient', () => {
  const body = main.slice(main.indexOf('static String mimeType'));
  const end = body.indexOf('return "text/html"');
  assert.ok(end > 0, 'mimeType not found in MainActivity.java');
  const mapped = new Set([...body.slice(0, end).matchAll(/endsWith\("(\.[A-Za-z0-9]+)"\)/g)].map((m) => m[1]));
  for (const file of walk('web')) {
    const ext = extname(file);
    if (!ext || ext === '.html' || file.endsWith('.LICENSE')) continue;
    assert.ok(mapped.has(ext), `${file}: extension ${ext} has no endsWith("${ext}") in MainActivity.mimeType (would be served as text/html)`);
  }
});

test('what seal() produces fits LoginServer SUBMISSION and MAX_BODY', () => {
  const java = server.match(/SUBMISSION\s*=\s*Pattern\.compile\("((?:[^"\\]|\\.)*)"\)/);
  assert.ok(java, 'SUBMISSION not found');
  const regex = new RegExp(java[1].replace(/\\\\/g, '\\'));
  const maxBody = Number(server.match(/MAX_BODY\s*=\s*(\d+)/)[1]);
  const key = nacl.randomBytes(KEY_BYTES);
  const longest = (() => { // the longest password seal() still accepts (the JSON must fit 1024 bytes)
    for (let n = 1000; n > 0; n -= 1) {
      try { seal(nacl, key, { login: 'jan@example.com', password: 'p'.repeat(n) }); return n; } catch { /* too long */ }
    }
    return 1;
  })();
  for (const length of [1, 300, 600, longest]) {
    const sealed = seal(nacl, key, { login: 'jan@example.com', password: 'p'.repeat(length) });
    const body = `${sealed.nonce}.${sealed.cipher}`;
    assert.match(body, regex, `password of ${length} bytes: ${body.length} chars rejected by SUBMISSION`);
    assert.ok(Buffer.byteLength(body) <= maxBody, `password of ${length} bytes: body ${body.length} > MAX_BODY ${maxBody}`);
  }
});

test('LoginServer STATES equal phonelink STATES', () => {
  const list = server.match(/STATES\s*=\s*\{([^}]*)\}/);
  assert.ok(list, 'STATES not found');
  const java = [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(java, STATES);
});

test('LoginServer FILES are exactly what the phone page requests', () => {
  const entries = [...server.matchAll(/files\.put\("([^"]*)",\s*"([^"]+)"\)/g)].filter((m) => m[1] !== '');
  assert.ok(entries.length > 0, 'no files.put found');
  const served = entries.map((m) => m[1]).sort();
  const html = readFileSync('web/phone/index.html', 'utf8');
  const requested = new Set([...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]));
  const js = readFileSync('web/phone/phone.js', 'utf8');
  for (const m of js.matchAll(/\bimport\b[^;]*?from\s*'\.\/([^']+)'/g)) requested.add(m[1]);
  assert.deepEqual(served, [...requested].sort());
  for (const [, key, value] of entries) assert.ok(existsSync(join('web', value)), `FILES "${key}" -> web/${value} does not exist`);
});
