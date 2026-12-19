import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../workers/os-tiles/worker.mjs';

const request = (path, options = {}) => new Request(`https://tiles.example${path}`, {
  headers: { 'CF-Connecting-IP': '192.0.2.1' },
  ...options,
});

function environment(allowed = true) {
  return {
    OS_MAPS_API_KEY: 'test-secret',
    MAPTILER_API_KEY: 'terrain-secret',
    TILE_RATE_LIMITER: {
      async limit({ key }) {
        assert.equal(key, '192.0.2.1');
        return { success: allowed };
      },
    },
  };
}

test('proxies only the requested OS tile and keeps the key out of the URL and response', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.os.uk/maps/raster/v1/zxy/Outdoor_3857/7/63/42.png');
    assert.equal(options.headers.key, 'test-secret');
    assert.equal(options.redirect, 'manual');
    return new Response('tile', {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=60',
        'Set-Cookie': 'private=value',
      },
    });
  });
  const response = await worker.fetch(request('/tiles/7/63/42.png'), environment());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'tile');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('set-cookie'), null);
});

test('rejects invalid paths, queries, coordinates and methods before calling OS', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('unexpected upstream request');
  });
  for (const path of [
    '/tiles/6/1/1.png', '/tiles/21/1/1.png', '/tiles/7/128/1.png',
    '/tiles/7/1/128.png', '/tiles/7/-1/1.png', '/tiles/7/01/1.png',
    '/tiles/7/1/1.png?key=other', '/tiles/7/1/1.jpg', '/other/7/1/1.png',
  ]) {
    assert.equal((await worker.fetch(request(path), environment())).status, 404, path);
  }
  const response = await worker.fetch(request('/tiles/7/1/1.png', { method: 'POST' }), environment());
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET');
  assert.equal(fetch.mock.callCount(), 0);
});

test('fails closed when the caller, rate limit or secret is unavailable', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('unexpected upstream request');
  });
  t.mock.method(console, 'error', () => {});
  const noIp = new Request('https://tiles.example/tiles/7/1/1.png');
  assert.equal((await worker.fetch(noIp, environment())).status, 403);
  assert.equal((await worker.fetch(request('/tiles/7/1/1.png'), environment(false))).status, 429);
  assert.equal((await worker.fetch(request('/tiles/7/1/1.png'), { ...environment(), OS_MAPS_API_KEY: '' })).status, 503);
  const failedLimiter = { ...environment(), TILE_RATE_LIMITER: { limit: async () => { throw new Error('unavailable'); } } };
  assert.equal((await worker.fetch(request('/tiles/7/1/1.png'), failedLimiter)).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test('does not expose upstream failures or cache error responses', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('sensitive upstream details', { status: 403 }));
  const response = await worker.fetch(request('/tiles/7/1/1.png'), environment());
  assert.equal(response.status, 502);
  assert.equal(await response.text(), 'Tile service unavailable');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('rejects upstream redirects without forwarding the key', async (t) => {
  t.mock.method(console, 'error', () => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 302,
    headers: { Location: 'https://other.example/' },
  }));
  const response = await worker.fetch(request('/tiles/7/1/1.png'), environment());
  assert.equal(response.status, 502);
  assert.equal(fetch.mock.callCount(), 1);
});

test('proxies MapTiler terrain tiles without exposing the key or upstream headers', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.maptiler.com/tiles/terrain-rgb/14/8191/8192.png?key=terrain-secret');
    assert.deepEqual(options, { redirect: 'manual' });
    return new Response('terrain', {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=60', 'Set-Cookie': 'private=value' },
    });
  });
  const response = await worker.fetch(request('/terrain/14/8191/8192.png'), environment());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'terrain');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(fetch.mock.callCount(), 1);
});

test('rejects invalid terrain requests and fails closed on missing credentials or rate limits', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('unexpected upstream request');
  });
  t.mock.method(console, 'error', () => {});
  for (const path of [
    '/terrain/15/1/1.png', '/terrain/0/1/0.png', '/terrain/14/16384/0.png',
    '/terrain/7/01/1.png', '/terrain/7/1/1.png?key=other',
    '/terrain/7/1/1.jpg', '/terrain/tiles.json',
  ]) {
    assert.equal((await worker.fetch(request(path), environment())).status, 404, path);
  }
  assert.equal((await worker.fetch(request('/terrain/0/0/0.png', { method: 'POST' }), environment())).status, 405);
  assert.equal((await worker.fetch(new Request('https://tiles.example/terrain/0/0/0.png'), environment())).status, 403);
  assert.equal((await worker.fetch(request('/terrain/0/0/0.png'), environment(false))).status, 429);
  assert.equal((await worker.fetch(request('/terrain/0/0/0.png'), { ...environment(), MAPTILER_API_KEY: '' })).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test('does not forward MapTiler redirects or expose upstream errors', async (t) => {
  t.mock.method(console, 'error', () => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 302,
    headers: { Location: 'https://other.example/?key=terrain-secret' },
  }));
  const response = await worker.fetch(request('/terrain/0/0/0.png'), environment());
  assert.equal(response.status, 502);
  assert.equal(await response.text(), 'Tile service unavailable');
  assert.equal(response.headers.get('location'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(fetch.mock.callCount(), 1);
});
