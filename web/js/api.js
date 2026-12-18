// Client for the service's TV API, mirroring what its web player sends.

export class AuthError extends Error {
  constructor(message, reason = '') {
    super(message);
    this.reason = reason;
  }
}

// serviceCode/serviceMessage come from the service's error body ({errorCode, errorMessage}); `code` is left to Shaka errors.
export class ApiError extends Error {
  constructor(status, message, { serviceCode, serviceMessage } = {}) {
    super(message);
    this.status = status;
    if (serviceCode !== undefined) this.serviceCode = serviceCode;
    if (serviceMessage !== undefined) this.serviceMessage = serviceMessage;
  }
}

// Reads {errorCode, errorMessage} from an error response; anything else gives no fields.
async function serviceError(response) {
  const fields = {};
  try {
    const d = JSON.parse(await response.text());
    if (d && Number.isInteger(d.errorCode)) fields.serviceCode = d.errorCode;
    if (d && typeof d.errorMessage === 'string') fields.serviceMessage = d.errorMessage;
  } catch {
    // not JSON
  }
  return fields;
}

// Only these refresh answers mean the refresh token itself was rejected.
const REFRESH_REJECTED = new Set([400, 401, 403]);

// The service's favourites take the channel as a product; its ids are numbers.
const favoriteBody = (channelId) => {
  const id = String(channelId);
  return { productId: /^\d+$/.test(id) ? Number(id) : id, productType: 'channel' };
};

export function createApi({ fetch, store, apiBase, platform = 'Linux', timeoutMs = 15000 }) {
  if (!apiBase) throw new Error('createApi: apiBase is required');
  let refreshing = null;
  const signal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);

  function headers(token, profileId = store.profileId) {
    return {
      'Content-type': 'application/json; charset=UTF-8',
      Authorization: `Bearer ${token}`,
      Platform: platform,
      'User-Profile-Id': String(profileId || 1),
    };
  }

  function postJson(path, body) {
    return fetch(apiBase + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal(),
    });
  }

  // One refresh at a time; concurrent 401s wait for the same promise. Only a rejected refresh token
  // ends the session: a server or network fault keeps the tokens for the next attempt.
  function refreshSession() {
    if (!refreshing) {
      refreshing = (async () => {
        const refreshToken = store.refresh;
        if (!refreshToken) {
          store.clearTokens();
          throw new AuthError('no refresh token');
        }
        const r = await postJson('login', { refreshToken, deviceId: store.deviceId() });
        if (REFRESH_REJECTED.has(r.status)) {
          store.clearTokens();
          throw new AuthError(`refresh failed (${r.status})`);
        }
        const d = r.ok ? await r.json().catch(() => null) : null;
        if (!d || !d.token || !d.refreshToken) {
          throw new ApiError(r.status, `refresh failed (${r.status})`, r.ok ? {} : await serviceError(r));
        }
        store.setTokens(d.token, d.refreshToken);
        return d.token;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  // profileId sends that profile's header instead of the current one; ignoreBody skips reading the answer (success is the status).
  async function request(method, path, body, { profileId, ignoreBody = false } = {}) {
    const url = path.startsWith('http') ? path : apiBase + path;
    const init = (token) => ({
      method,
      headers: headers(token, profileId),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal(),
    });
    const token = store.session;
    if (!token) throw new AuthError('not logged in');
    let r = await fetch(url, init(token));
    if (r.status === 401) {
      r = await fetch(url, init(await refreshSession()));
      if (r.status === 401) {
        if (url.startsWith(apiBase)) {
          store.clearTokens();
          throw new AuthError('unauthorized after refresh');
        }
        // The session was just refreshed, so a 401 from another host (DRM pre-auth) concerns only this request.
        throw new ApiError(401, `${method} ${path} -> 401`, await serviceError(r));
      }
    }
    if (!r.ok) throw new ApiError(r.status, `${method} ${path} -> ${r.status}`, await serviceError(r));
    if (ignoreBody) return null;
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  }

  return {
    async login(login, password) {
      const r = await postJson('login', { login, password, deviceId: store.deviceId() });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.token || !d.refreshToken) {
        throw new AuthError(`login failed (${r.status})`, (d && d.errorMessage) || '');
      }
      store.setTokens(d.token, d.refreshToken);
    },
    async channels() {
      const d = await request('GET', 'channels');
      return (d && d.channels) || [];
    },
    async epg(channelIds, fromSec, durationSec) {
      const d = await request('POST', 'epg', { channelIds, date: fromSec, duration: durationSec });
      return Array.isArray(d) ? d : [];
    },
    async profiles() {
      const list = await request('GET', 'profiles');
      return Array.isArray(list) ? list : [];
    },
    async favorites(profileId) {
      const d = await request('GET', `favoritechannels/${profileId}`);
      const list = d && Array.isArray(d.channels) ? d.channels : [];
      return list.map((x) => String(x && typeof x === 'object' ? x.id : x));
    },
    markFavorite(profileId, channelId) {
      return request('POST', `markfavorite/${profileId}`, favoriteBody(channelId), { profileId, ignoreBody: true });
    },
    unmarkFavorite(profileId, channelId) {
      return request('POST', `unmarkfavorite/${profileId}`, favoriteBody(channelId), { profileId, ignoreBody: true });
    },
    preAuth(channel) {
      return request('GET', `${channel.preAuthTokenUri}?cid=${channel.drmId}&type=${channel.preAuthType || 'TIVI'}`);
    },
    // The catalogue's rows (groups) of a row, and the items of a row, a page at a time.
    vodRows(rowId, start, count) {
      return request('POST', 'vod/rows', { rowId, start: String(start), count });
    },
    vodItems(rowId, start, count) {
      return request('POST', 'vod/items', { rowId, start, count });
    },
    // Where an archived programme (productId 'cutv:<EPG id>') plays: { uri, drmInfo, position, ... }.
    playback(productId, productType) {
      return request('POST', 'playbackUrl', { productId, productType });
    },
    sessionToken: () => store.session,
    profileId: () => store.profileId,
    refreshSession,
  };
}
