// What to do after a playback failure. Pure: main.js runs the returned action.
import { AuthError, ApiError } from './api.js';

export const OFFLINE_MESSAGE = 'Brak połączenia';
export const PLAY_FAILED_MESSAGE = 'Nie udało się włączyć kanału';
export const OPERATOR_NETWORK_ONLY_MESSAGE = 'Ten kanał jest dostępny tylko w sieci operatora';
export const NO_WIDEVINE_MESSAGE = 'To urządzenie nie obsługuje odtwarzania chronionych kanałów (Widevine)';
export const NETWORK_RETRY_MS = 5000;
export const PLAY_RETRY_MS = 1000;

// The service's errorCode for a channel limited to operator networks (pre-auth HTTP 442, sometimes the licence server).
const NETWORK_ONLY_ERROR_CODE = 19;
// Shaka BAD_HTTP_STATUS: data = [uri, status, responseText, headers, requestType, ...].
const SHAKA_BAD_HTTP_STATUS = 1001;
const MAX_WRAPPING = 4;
// Shaka REQUESTED_KEY_SYSTEM_CONFIG_UNAVAILABLE: the device has no usable Widevine.
const SHAKA_NO_KEY_SYSTEM = 6001;
// Shaka HTTP_ERROR (no answer) and TIMEOUT.
const SHAKA_OFFLINE = new Set([1002, 1003]);
// 4xx answers that are worth another try.
const TRANSIENT_4XX = new Set([401, 408, 429]);

// The service's errorCode carried by an error: ApiError.serviceCode, or the JSON body of a Shaka BAD_HTTP_STATUS,
// also when wrapped in data[0] (e.g. 6007 LICENSE_REQUEST_FAILED). Bad or missing data gives undefined.
export function serviceCodeOf(err, depth = 0) {
  if (!err || typeof err !== 'object' || depth > MAX_WRAPPING) return undefined;
  if (Number.isInteger(err.serviceCode)) return err.serviceCode;
  const data = Array.isArray(err.data) ? err.data : [];
  if (err.code === SHAKA_BAD_HTTP_STATUS) {
    if (typeof data[2] !== 'string') return undefined;
    try {
      const body = JSON.parse(data[2]);
      return body && Number.isInteger(body.errorCode) ? body.errorCode : undefined;
    } catch {
      return undefined; // not JSON (e.g. an HTML error page)
    }
  }
  const inner = data[0];
  return inner && typeof inner === 'object' && 'code' in inner ? serviceCodeOf(inner, depth + 1) : undefined;
}

// 'auth' | 'offline' | 'restricted' | 'unsupported' | 'refused' | 'retryable'
export function classifyError(err) {
  if (err instanceof AuthError) return 'auth';
  if (serviceCodeOf(err) === NETWORK_ONLY_ERROR_CODE) return 'restricted';
  if (err && err.code === SHAKA_NO_KEY_SYSTEM) return 'unsupported';
  // fetch failures are TypeError, AbortSignal.timeout gives TimeoutError.
  if (err instanceof TypeError || (err && err.name === 'TimeoutError')) return 'offline';
  if (err && SHAKA_OFFLINE.has(err.code)) return 'offline';
  if (err instanceof ApiError) {
    if (err.status >= 400 && err.status <= 499 && !TRANSIENT_4XX.has(err.status)) return 'refused';
  }
  return 'retryable';
}

export function recoveryAction({ kind, attempt }) {
  switch (kind) {
    case 'auth':
      return { type: 'auth' };
    case 'offline':
      return { type: 'retry', attempt, ms: NETWORK_RETRY_MS, toast: OFFLINE_MESSAGE, refreshChannels: true };
    case 'restricted':
      return { type: 'fail', message: OPERATOR_NETWORK_ONLY_MESSAGE };
    case 'unsupported':
      return { type: 'fail', message: NO_WIDEVINE_MESSAGE };
    case 'refused':
      return { type: 'fail', message: PLAY_FAILED_MESSAGE };
    default:
      if (attempt === 0) return { type: 'retry', attempt: 1, ms: PLAY_RETRY_MS, refreshChannels: true };
      return { type: 'fail', message: PLAY_FAILED_MESSAGE };
  }
}
