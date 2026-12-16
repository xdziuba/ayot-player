import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError, ApiError } from '../web/js/api.js';
import {
  classifyError, recoveryAction,
  OFFLINE_MESSAGE, PLAY_FAILED_MESSAGE, OPERATOR_NETWORK_ONLY_MESSAGE, NO_WIDEVINE_MESSAGE, NETWORK_RETRY_MS, PLAY_RETRY_MS,
} from '../web/js/recovery.js';

const timeout = () => Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });
const shaka = (code, severity = 2) => ({ code, severity, category: Math.floor(code / 1000) });

test('the exported copy and timings match the spec', () => {
  assert.equal(OFFLINE_MESSAGE, 'Brak połączenia');
  assert.equal(PLAY_FAILED_MESSAGE, 'Nie udało się włączyć kanału');
  assert.equal(OPERATOR_NETWORK_ONLY_MESSAGE, 'Ten kanał jest dostępny tylko w sieci operatora');
  assert.equal(NETWORK_RETRY_MS, 5000);
  assert.equal(PLAY_RETRY_MS, 1000);
});

// Shaka BAD_HTTP_STATUS: data = [uri, status, responseText, headers, requestType]; 6007 wraps it in data[0].
const networkOnly19 = JSON.stringify({ status: 'error', errorType: 'Atv\\Lib\\AtvException', errorCode: 19, errorMessage: 'outside the operator network' });
const badStatus = (text, status = 442) => ({ severity: 2, category: 1, code: 1001, data: ['https://lic.example/proxy', status, text, {}, 2] });
const licenceFailed = (inner) => ({ severity: 2, category: 6, code: 6007, data: inner === undefined ? undefined : [inner] });
const cyclic = licenceFailed(null);
cyclic.data = [cyclic];

const cases = [
  ['Shaka 6007 wrapping 1001 with service errorCode 19', licenceFailed(badStatus(networkOnly19)), 'restricted'],
  ['Shaka 1001 with service errorCode 19', badStatus(networkOnly19), 'restricted'],
  ['Shaka 6007 wrapping 1001 with non-JSON text', licenceFailed(badStatus('<html>Forbidden</html>', 403)), 'retryable'],
  ['Shaka 6007 without data', licenceFailed(undefined), 'retryable'],
  ['Shaka 6007 with empty data', { code: 6007, severity: 2, data: [] }, 'retryable'],
  ['Shaka 1001 with service errorCode 5', badStatus(JSON.stringify({ status: 'error', errorCode: 5 }), 400), 'retryable'],
  ['Shaka 1001 with null response text', badStatus(null, 500), 'retryable'],
  ['Shaka 1001 with JSON null body', badStatus('null'), 'retryable'],
  ['Shaka 6007 whose data[0] is a string', licenceFailed('https://lic.example/proxy'), 'retryable'],
  ['Shaka error whose data[0] wraps itself', cyclic, 'retryable'],

  ['AuthError', new AuthError('unauthorized after refresh'), 'auth'],
  ['TypeError (fetch failed)', new TypeError('Failed to fetch'), 'offline'],
  ['TimeoutError', timeout(), 'offline'],
  ['Shaka 1002 HTTP_ERROR', shaka(1002), 'offline'],
  ['Shaka 1003 TIMEOUT', shaka(1003, 1), 'offline'],
  ['ApiError 442 with serviceCode 19', new ApiError(442, 'x', { serviceCode: 19, serviceMessage: 'outside the operator network' }), 'restricted'],
  ['ApiError 442 without serviceCode', new ApiError(442, 'x'), 'refused'],
  ['ApiError 400', new ApiError(400, 'x'), 'refused'],
  ['ApiError 403', new ApiError(403, 'x'), 'refused'],
  ['ApiError 404', new ApiError(404, 'x'), 'refused'],
  ['ApiError 499', new ApiError(499, 'x'), 'refused'],
  ['ApiError 401 (DRM host)', new ApiError(401, 'x'), 'retryable'],
  ['ApiError 408', new ApiError(408, 'x'), 'retryable'],
  ['ApiError 429', new ApiError(429, 'x'), 'retryable'],
  ['ApiError 0', new ApiError(0, 'no profiles'), 'retryable'],
  ['ApiError 500', new ApiError(500, 'x'), 'retryable'],
  ['ApiError 503', new ApiError(503, 'x'), 'retryable'],
  ['ApiError 200 (malformed answer)', new ApiError(200, 'x'), 'retryable'],
  ['ApiError 500 with another serviceCode', new ApiError(500, 'x', { serviceCode: 3 }), 'retryable'],
  ['Shaka 1001 BAD_HTTP_STATUS', shaka(1001), 'retryable'],
  ['Shaka 6007 LICENSE_REQUEST_FAILED', shaka(6007), 'retryable'],
  ['Shaka 3016 VIDEO_ERROR', shaka(3016), 'retryable'],
  ['plain Error', new Error('boom'), 'retryable'],
  ['null (stall without an error)', null, 'retryable'],
  ['undefined', undefined, 'retryable'],
];

for (const [name, err, kind] of cases) {
  test(`classifyError: ${name} → ${kind}`, () => {
    assert.equal(classifyError(err), kind);
  });
}

test('recoveryAction: auth hands over to the login screen', () => {
  assert.deepEqual(recoveryAction({ kind: 'auth', attempt: 0 }), { type: 'auth' });
});

test('recoveryAction: offline retries every 5 s forever with the same attempt and a fresh channel list', () => {
  assert.deepEqual(recoveryAction({ kind: 'offline', attempt: 0 }), { type: 'retry', attempt: 0, ms: 5000, toast: 'Brak połączenia', refreshChannels: true });
  assert.deepEqual(recoveryAction({ kind: 'offline', attempt: 1 }), { type: 'retry', attempt: 1, ms: 5000, toast: 'Brak połączenia', refreshChannels: true });
});

test('recoveryAction: a channel limited to operator networks fails at once with its own message', () => {
  assert.deepEqual(recoveryAction({ kind: 'restricted', attempt: 0 }), { type: 'fail', message: 'Ten kanał jest dostępny tylko w sieci operatora' });
});

test('recoveryAction: a permanent refusal fails at once', () => {
  assert.deepEqual(recoveryAction({ kind: 'refused', attempt: 0 }), { type: 'fail', message: 'Nie udało się włączyć kanału' });
});

test('recoveryAction: a retryable error gets one retry after 1 s with a fresh channel list, then fails', () => {
  assert.deepEqual(recoveryAction({ kind: 'retryable', attempt: 0 }), { type: 'retry', attempt: 1, ms: 1000, refreshChannels: true });
  assert.deepEqual(recoveryAction({ kind: 'retryable', attempt: 1 }), { type: 'fail', message: 'Nie udało się włączyć kanału' });
  assert.deepEqual(recoveryAction({ kind: 'retryable', attempt: 2 }), { type: 'fail', message: 'Nie udało się włączyć kanału' });
});

test('recoveryAction composes with classifyError for the observed TVP Sport refusal', () => {
  const err = new ApiError(442, 'GET preauth -> 442', { serviceCode: 19, serviceMessage: 'User has no access to this channel outside the operator network.' });
  assert.deepEqual(recoveryAction({ kind: classifyError(err), attempt: 0 }), { type: 'fail', message: OPERATOR_NETWORK_ONLY_MESSAGE });
});

test('a device without Widevine fails at once with its own message', () => {
  assert.equal(classifyError(shaka(6001)), 'unsupported');
  assert.deepEqual(recoveryAction({ kind: 'unsupported', attempt: 0 }), { type: 'fail', message: NO_WIDEVINE_MESSAGE });
  assert.equal(NO_WIDEVINE_MESSAGE, 'To urządzenie nie obsługuje odtwarzania chronionych kanałów (Widevine)');
});
