import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getMapRasterSource, getMapTerrainSource } from '../src/lib/map-raster-source';

test('uses the proxy when configured and preserves the existing fallbacks', (t) => {
  const oldProxy = process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL;
  const oldKey = process.env.NEXT_PUBLIC_OS_MAPS_API_KEY;
  t.after(() => {
    if (oldProxy === undefined) delete process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL;
    else process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL = oldProxy;
    if (oldKey === undefined) delete process.env.NEXT_PUBLIC_OS_MAPS_API_KEY;
    else process.env.NEXT_PUBLIC_OS_MAPS_API_KEY = oldKey;
  });

  process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL = 'https://tiles.example/';
  process.env.NEXT_PUBLIC_OS_MAPS_API_KEY = 'old-key';
  assert.deepEqual(getMapRasterSource().tiles, ['https://tiles.example/tiles/{z}/{x}/{y}.png']);

  delete process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL;
  assert.deepEqual(getMapRasterSource().tiles, [
    'https://api.os.uk/maps/raster/v1/zxy/Outdoor_3857/{z}/{x}/{y}.png?key=old-key',
  ]);
  delete process.env.NEXT_PUBLIC_OS_MAPS_API_KEY;
  assert.deepEqual(getMapRasterSource().tiles, ['https://tile.opentopomap.org/{z}/{x}/{y}.png']);

  process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL = 'https://tiles.example/path';
  assert.throws(() => getMapRasterSource(), /NEXT_PUBLIC_OS_TILE_PROXY_URL/);
});

test('uses the terrain proxy when configured, otherwise preserves the direct-key fallback', (t) => {
  const oldProxy = process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL;
  const oldKey = process.env.NEXT_PUBLIC_MAPTILER_KEY;
  t.after(() => {
    if (oldProxy === undefined) delete process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL;
    else process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL = oldProxy;
    if (oldKey === undefined) delete process.env.NEXT_PUBLIC_MAPTILER_KEY;
    else process.env.NEXT_PUBLIC_MAPTILER_KEY = oldKey;
  });

  process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL = 'https://tiles.example/';
  process.env.NEXT_PUBLIC_MAPTILER_KEY = 'old-key';
  const source = getMapTerrainSource();
  assert.deepEqual(source?.tiles, ['https://tiles.example/terrain/{z}/{x}/{y}.png']);
  assert.equal(source?.maxzoom, 14);
  assert.equal(source?.encoding, 'mapbox');
  assert.ok(!JSON.stringify(source).includes('old-key'));

  delete process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL;
  assert.equal(getMapTerrainSource()?.url, 'https://api.maptiler.com/tiles/terrain-rgb/tiles.json?key=old-key');
  delete process.env.NEXT_PUBLIC_MAPTILER_KEY;
  assert.equal(getMapTerrainSource(), null);

  process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL = 'https://tiles.example/path';
  assert.throws(() => getMapTerrainSource(), /NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL/);
});
