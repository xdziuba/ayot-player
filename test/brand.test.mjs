import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The operator's name, spelled backwards so that this file never contains it.
const BANNED = 'ayot'.split('').reverse().join('');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const IS_CHECKOUT = existsSync(join(ROOT, '.git'));
const ALLOWED = (path) => path === 'web/provider.json' || path.startsWith('web/vendor/');

function repoFiles() {
  const out = execFileSync('git', ['-C', ROOT, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

test('the operator name appears in no file path', (t) => {
  if (!IS_CHECKOUT) return t.skip('not a git checkout');
  const bad = repoFiles().filter((p) => !ALLOWED(p) && p.toLowerCase().includes(BANNED));
  assert.deepEqual(bad, []);
});

test('the operator name appears in no file outside web/provider.json, web/vendor/ and one README line', (t) => {
  if (!IS_CHECKOUT) return t.skip('not a git checkout');
  const hits = [];
  for (const path of repoFiles()) {
    if (ALLOWED(path)) continue;
    let text;
    try { text = readFileSync(join(ROOT, path), 'latin1'); } catch { continue; } // deleted in the working tree
    text.split('\n').forEach((line, i) => { if (line.toLowerCase().includes(BANNED)) hits.push(`${path}:${i + 1}`); });
  }
  // The one exception: the disclaimer under the README's title says whose service this player is for.
  const readme = hits.filter((h) => h.startsWith('README.md:'));
  assert.ok(readme.length <= 1 && readme.every((h) => Number(h.split(':')[1]) <= 6), `README names the operator only once, under the title: ${readme}`);
  assert.deepEqual(hits.filter((h) => !h.startsWith('README.md:')), []);
});
