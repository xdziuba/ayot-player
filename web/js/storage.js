// localStorage wrapper. Token and device-id keys match the service's web player so the session format is identical.
export const KEYS = {
  session: 'dottv: sessionToken',
  refresh: 'dottv: refreshToken',
  deviceId: 'device_id',
  profileId: 'tv:profileId',
  lastChannel: 'tv:lastChannelId',
  channels: 'tv:channels',
  prefs: 'tv:prefs',
  favorites: 'tv:favorites',
};

export function createStore(backend, uuid = () => crypto.randomUUID()) {
  // null/undefined removes the key, so it never holds the string "null".
  const put = (key, value) => (value == null ? backend.removeItem(key) : backend.setItem(key, String(value)));
  // A JSON object stored under `key`; anything else (missing, broken, an array) reads as null.
  const readObject = (key) => {
    try {
      const value = JSON.parse(backend.getItem(key) || 'null');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  };
  return {
    get session() { return backend.getItem(KEYS.session); },
    get refresh() { return backend.getItem(KEYS.refresh); },
    setTokens(token, refreshToken) {
      backend.setItem(KEYS.session, token);
      backend.setItem(KEYS.refresh, refreshToken);
    },
    clearTokens() {
      backend.removeItem(KEYS.session);
      backend.removeItem(KEYS.refresh);
    },
    deviceId() {
      let id = backend.getItem(KEYS.deviceId);
      if (!id) {
        id = uuid();
        backend.setItem(KEYS.deviceId, id);
      }
      return id;
    },
    get profileId() { return backend.getItem(KEYS.profileId); },
    set profileId(value) { put(KEYS.profileId, value); },
    get lastChannelId() { return backend.getItem(KEYS.lastChannel); },
    set lastChannelId(value) { put(KEYS.lastChannel, value); },
    get cachedChannels() {
      try {
        return JSON.parse(backend.getItem(KEYS.channels) || 'null');
      } catch {
        return null;
      }
    },
    set cachedChannels(list) { backend.setItem(KEYS.channels, JSON.stringify(list)); },
    get prefs() { return readObject(KEYS.prefs) || {}; },
    set prefs(value) { backend.setItem(KEYS.prefs, JSON.stringify(value)); },
    favorites(profileId) {
      const all = readObject(KEYS.favorites);
      const list = all && all[String(profileId)];
      return Array.isArray(list) ? list.map(String) : null;
    },
    setFavorites(profileId, ids) {
      const all = readObject(KEYS.favorites) || {};
      all[String(profileId)] = ids.map(String);
      backend.setItem(KEYS.favorites, JSON.stringify(all));
    },
    // Logout: everything tied to the account goes; device settings, the device id and the last channel stay.
    clearAccount() {
      backend.removeItem(KEYS.session);
      backend.removeItem(KEYS.refresh);
      backend.removeItem(KEYS.profileId);
      backend.removeItem(KEYS.channels);
      backend.removeItem(KEYS.favorites);
    },
  };
}
