import test from 'node:test';
import assert from 'node:assert/strict';
import { showLoading } from '../web/js/ui/loading.js';

test('the loading box shows after 800 ms, changes its text after 5 s and hides', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const box = { hidden: true, textContent: '' };
  const hide = showLoading(box, () => true);
  t.mock.timers.tick(799);
  assert.equal(box.hidden, true);
  t.mock.timers.tick(1);
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, 'Ładowanie kanału…');
  t.mock.timers.tick(4200);
  assert.equal(box.textContent, 'Przygotowanie odtwarzania…');
  hide();
  assert.equal(box.hidden, true);
});

test('a newer channel owns the box', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const box = { hidden: true, textContent: '' };
  let current = true;
  const hide = showLoading(box, () => current);
  current = false;
  t.mock.timers.tick(6000);
  assert.equal(box.hidden, true);
  box.hidden = false;
  hide();
  assert.equal(box.hidden, false);
});
