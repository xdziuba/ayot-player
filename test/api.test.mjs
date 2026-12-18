import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, AuthError, ApiError } from '../web/js/api.js';
import { createStore } from '../web/js/storage.js';

const API_BASE = 'https://api.example.test/';

function memoryBackend() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function fakeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const call = {
      url,
      method: init.method || 'GET',
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const [status, body, contentType] = await handler(call);
    // A third element sends the body as raw text with that content type (e.g. an HTML error page).
    const text = body === undefined ? null : contentType ? body : JSON.stringify(body);
    return new Response(text, {
      status,
      headers: { 'content-type': contentType || 'application/json' },
    });
  };
  return { fetch, calls };
}

function setup(handler, { loggedIn = true } = {}) {
  const store = createStore(memoryBackend(), () => 'dev-1');
  if (loggedIn) {
    store.setTokens('old', 'r1');
    store.profileId = 42;
  }
  const server = fakeFetch(handler);
  const api = createApi({ fetch: server.fetch, store, apiBase: API_BASE, platform: 'Linux' });
  return { store, server, api };
}

test('login posts credentials with the device id and stores both tokens', async () => {
  const { api, store, server } = setup(() => [200, { token: 'T', refreshToken: 'R' }], { loggedIn: false });
  await api.login('jan@example.com', 'secret');
  assert.equal(server.calls[0].url, API_BASE + 'login');
  assert.equal(server.calls[0].method, 'POST');
  assert.deepEqual(server.calls[0].body, { login: 'jan@example.com', password: 'secret', deviceId: 'dev-1' });
  assert.equal(store.session, 'T');
  assert.equal(store.refresh, 'R');
});

test('login with wrong credentials throws AuthError and stores nothing', async () => {
  const { api, store } = setup(() => [401, { message: 'bad' }], { loggedIn: false });
  await assert.rejects(api.login('x', 'y'), AuthError);
  assert.equal(store.session, null);
});

test("login rejected by the server exposes the service's error message", async () => {
  const { api, store } = setup(
    () => [401, { status: 'error', errorCode: 1, errorMessage: 'Authorization failed, reason: Bruteforce detected, login attempt blocked.' }],
    { loggedIn: false },
  );
  await assert.rejects(api.login('x', 'y'), (err) => err instanceof AuthError && err.reason.includes('Bruteforce'));
  assert.equal(store.session, null);
});

test('requests send the bearer token, platform and profile headers', async () => {
  const { api, server } = setup(() => [200, { channels: [{ id: 1 }] }]);
  assert.deepEqual(await api.channels(), [{ id: 1 }]);
  const call = server.calls[0];
  assert.equal(call.url, API_BASE + 'channels');
  assert.equal(call.headers.Authorization, 'Bearer old');
  assert.equal(call.headers.Platform, 'Linux');
  assert.equal(call.headers['User-Profile-Id'], '42');
});

test('concurrent 401 responses share a single token refresh', async () => {
  const { api, store, server } = setup((call) => {
    if (call.url === API_BASE + 'login') return [200, { token: 'new', refreshToken: 'r2' }];
    return call.headers.Authorization === 'Bearer new' ? [200, { channels: [] }] : [401];
  });
  await Promise.all([api.channels(), api.channels()]);
  const refreshes = server.calls.filter((c) => c.url === API_BASE + 'login');
  assert.equal(refreshes.length, 1);
  assert.deepEqual(refreshes[0].body, { refreshToken: 'r1', deviceId: 'dev-1' });
  assert.equal(store.session, 'new');
  assert.equal(store.refresh, 'r2');
});

test('a failed refresh clears the session and throws AuthError', async () => {
  const { api, store } = setup(() => [401]);
  await assert.rejects(api.channels(), AuthError);
  assert.equal(store.session, null);
  assert.equal(store.refresh, null);
});

test('calls without a session throw AuthError without touching the network', async () => {
  const { api, server } = setup(() => [200, {}], { loggedIn: false });
  await assert.rejects(api.channels(), AuthError);
  assert.equal(server.calls.length, 0);
});

test('other HTTP errors raise ApiError with the status', async () => {
  const { api } = setup(() => [500]);
  await assert.rejects(api.channels(), (err) => err instanceof ApiError && err.status === 500);
});

test('epg posts the channel filter and the time window', async () => {
  const { api, server } = setup(() => [200, [{ channelId: 1, programs: [] }]]);
  assert.deepEqual(await api.epg('all', 1000, 3600), [{ channelId: 1, programs: [] }]);
  assert.equal(server.calls[0].url, API_BASE + 'epg');
  assert.equal(server.calls[0].method, 'POST');
  assert.deepEqual(server.calls[0].body, { channelIds: 'all', date: 1000, duration: 3600 });
});

test('preAuth calls the channel preAuthTokenUri with cid and type TIVI', async () => {
  const { api, server } = setup(() => [200, { headerName: 'X-Token', headerValue: 'v' }]);
  const r = await api.preAuth({ preAuthTokenUri: 'https://drm.example/preauth', drmId: 'd1' });
  assert.deepEqual(r, { headerName: 'X-Token', headerValue: 'v' });
  assert.equal(server.calls[0].url, 'https://drm.example/preauth?cid=d1&type=TIVI');
});

test('a 401 from the DRM host after a successful refresh fails the request but keeps the session', async () => {
  const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [200, { token: 'new', refreshToken: 'r2' }] : [401]));
  await assert.rejects(
    api.preAuth({ preAuthTokenUri: 'https://drm.example/preauth', drmId: 'd1' }),
    (err) => err instanceof ApiError && err.status === 401,
  );
  assert.equal(store.session, 'new');
});

test('an API 401 even after a successful refresh logs out', async () => {
  const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [200, { token: 'new', refreshToken: 'r2' }] : [401]));
  await assert.rejects(api.channels(), AuthError);
  assert.equal(store.session, null);
});

test('after a failed refresh the next 401 starts a new refresh', async () => {
  let refreshOk = false;
  const { api, store, server } = setup((call) => {
    if (call.url === API_BASE + 'login') return refreshOk ? [200, { token: 'new', refreshToken: 'r3' }] : [401];
    return call.headers.Authorization === 'Bearer new' ? [200, { channels: [] }] : [401];
  });
  await assert.rejects(api.channels(), AuthError);
  store.setTokens('again', 'r2');
  refreshOk = true;
  assert.deepEqual(await api.channels(), []);
  const refreshes = server.calls.filter((c) => c.url === API_BASE + 'login');
  assert.equal(refreshes.length, 2);
  assert.deepEqual(refreshes[1].body, { refreshToken: 'r2', deviceId: 'dev-1' });
});

test('a refresh answered with 500 keeps the tokens and throws ApiError', async () => {
  const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [500] : [401]));
  await assert.rejects(api.channels(), (err) => err instanceof ApiError && !(err instanceof AuthError) && err.status === 500);
  assert.equal(store.session, 'old');
  assert.equal(store.refresh, 'r1');
});

test('a refresh answered with 200 and an HTML body keeps the tokens', async () => {
  const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [200, '<html>maintenance</html>', 'text/html'] : [401]));
  await assert.rejects(api.channels(), (err) => err instanceof ApiError && err.status === 200);
  assert.equal(store.session, 'old');
  assert.equal(store.refresh, 'r1');
});

test('a refresh answered with 200 but no tokens keeps the tokens', async () => {
  const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [200, { token: 'only-one' }] : [401]));
  await assert.rejects(api.channels(), (err) => err instanceof ApiError && err.status === 200);
  assert.equal(store.session, 'old');
  assert.equal(store.refresh, 'r1');
});

for (const status of [400, 401, 403]) {
  test(`a refresh answered with ${status} clears the tokens and throws AuthError`, async () => {
    const { api, store } = setup((call) => (call.url === API_BASE + 'login' ? [status, { status: 'error' }] : [401]));
    await assert.rejects(api.channels(), AuthError);
    assert.equal(store.session, null);
    assert.equal(store.refresh, null);
  });
}

test('a network failure during the refresh propagates unchanged and keeps the tokens', async () => {
  const { api, store } = setup((call) => {
    if (call.url === API_BASE + 'login') throw new TypeError('Failed to fetch');
    return [401];
  });
  await assert.rejects(api.channels(), (err) => err instanceof TypeError && err.message === 'Failed to fetch');
  assert.equal(store.session, 'old');
  assert.equal(store.refresh, 'r1');
});

test("an error response carries the service's errorCode and errorMessage", async () => {
  const body = {
    status: 'error',
    errorType: 'Atv\\Lib\\AtvException',
    errorCode: 19,
    errorMessage: 'User has no access to this channel outside the operator network. Channel access limited to operator networks.',
  };
  const { api, store } = setup(() => [442, body]);
  await assert.rejects(api.preAuth({ preAuthTokenUri: 'https://drm.example/preauth', drmId: 'd1' }), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 442);
    assert.equal(err.serviceCode, 19);
    assert.match(err.serviceMessage, /^User has no access/);
    assert.equal(err.code, undefined);
    return true;
  });
  assert.equal(store.session, 'old');
});

test('an error response without a service body has no serviceCode', async () => {
  const { api } = setup(() => [502, '<html>Bad gateway</html>', 'text/html']);
  await assert.rejects(api.channels(), (err) => err instanceof ApiError && err.status === 502 && err.serviceCode === undefined && err.serviceMessage === undefined);
});

test("a 401 from the DRM host after a refresh also carries the service's error fields", async () => {
  const { api } = setup((call) => (call.url === API_BASE + 'login'
    ? [200, { token: 'new', refreshToken: 'r2' }]
    : [401, { status: 'error', errorCode: 7, errorMessage: 'denied' }]));
  await assert.rejects(
    api.preAuth({ preAuthTokenUri: 'https://drm.example/preauth', drmId: 'd1' }),
    (err) => err instanceof ApiError && err.status === 401 && err.serviceCode === 7 && err.serviceMessage === 'denied',
  );
});

test('createApi requires apiBase', () => {
  assert.throws(() => createApi({ fetch: async () => new Response('{}'), store: createStore(memoryBackend(), () => 'dev') }), /apiBase is required/);
});

test('profiles returns the account profiles as they come', async () => {
  const { api, server } = setup(() => [200, [{ id: 1, profile_name: 'A' }]]);
  assert.deepEqual(await api.profiles(), [{ id: 1, profile_name: 'A' }]);
  assert.equal(server.calls[0].url, API_BASE + 'profiles');
  assert.equal(server.calls[0].method, 'GET');
});

test('profiles gives an empty list for a body that is not a list', async () => {
  const { api } = setup(() => [200, { error: 'x' }]);
  assert.deepEqual(await api.profiles(), []);
});

test('favorites reads the channel ids of a profile as strings', async () => {
  const { api, server } = setup(() => [200, { channels: [173, '174', { id: 179 }] }]);
  assert.deepEqual(await api.favorites('42'), ['173', '174', '179']);
  assert.equal(server.calls[0].url, API_BASE + 'favoritechannels/42');
  assert.equal(server.calls[0].method, 'GET');
  assert.equal(server.calls[0].headers.Authorization, 'Bearer old');
});

test('favorites of a profile without any is an empty list', async () => {
  const { api } = setup(() => [200, {}]);
  assert.deepEqual(await api.favorites('42'), []);
});

test('markFavorite and unmarkFavorite post the channel as a product', async () => {
  const { api, server } = setup(() => [200]);
  await api.markFavorite('42', '173');
  await api.unmarkFavorite('42', 'x9');
  assert.deepEqual(server.calls.map((c) => [c.method, c.url, c.body]), [
    ['POST', API_BASE + 'markfavorite/42', { productId: 173, productType: 'channel' }],
    ['POST', API_BASE + 'unmarkfavorite/42', { productId: 'x9', productType: 'channel' }],
  ]);
});

test('markFavorite resolves on a plain-text OK and sends its own profile header', async () => {
  const { api, store, server } = setup(() => [200, 'OK', 'text/plain']);
  store.profileId = '7';
  await api.markFavorite('5', '12');
  assert.equal(server.calls[0].headers['User-Profile-Id'], '5');
});

test('unmarkFavorite resolves on an empty 200 body; a non-2xx answer still rejects', async () => {
  const ok = setup(() => [200]);
  await ok.api.unmarkFavorite('5', '12');
  const bad = setup(() => [500, { errorMessage: 'x' }]);
  await assert.rejects(bad.api.markFavorite('5', '12'), ApiError);
  await assert.rejects(bad.api.unmarkFavorite('5', '12'), ApiError);
});

test("preAuth asks for the channel's token type (the archive: CUTV); playback asks where a product plays", async () => {
  const { api, server } = setup(() => [200, { uri: 'https://cdn/a.mpd' }]);
  await api.preAuth({ preAuthTokenUri: 'https://drm.example/preauth', drmId: 'd1', preAuthType: 'CUTV' });
  assert.equal(server.calls[0].url, 'https://drm.example/preauth?cid=d1&type=CUTV');
  const r = await api.playback('cutv:5', 'cutv');
  assert.equal(server.calls[1].url, API_BASE + 'playbackUrl');
  assert.equal(server.calls[1].method, 'POST');
  assert.deepEqual(server.calls[1].body, { productId: 'cutv:5', productType: 'cutv' });
  assert.equal(r.uri, 'https://cdn/a.mpd');
});
