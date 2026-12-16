import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../web/js/webview-check.js', import.meta.url), 'utf8');

function run(userAgent) {
  const added = [];
  const document = {
    createElement: () => ({ style: {} }),
    body: { appendChild: (el) => added.push(el) },
  };
  vm.runInNewContext(code, { navigator: { userAgent }, document });
  return added;
}

const ua = (major) => `Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${major}.0.0.0 Safari/537.36`;

test('a WebView new enough shows nothing', () => {
  assert.equal(run(ua(89)).length, 0);
  assert.equal(run(ua(88)).length, 1, 'top-level await needs 89');
  assert.equal(run(ua(158)).length, 0);
});

test('an older WebView gets the message with both versions', () => {
  const [box] = run(ua(74));
  assert.match(box.textContent, /w wersji 89 lub nowszej \(na tym urządzeniu jest 74\)/);
  assert.match(box.textContent, /Zaktualizuj Android System WebView/);
});

test('a user agent without a Chrome version counts as too old', () => {
  assert.equal(run('Mozilla/5.0').length, 1);
});

test('the script parses as ES5 (no let/const/arrows/template strings)', () => {
  assert.doesNotMatch(code, /\b(let|const)\s|=>|`/);
});
