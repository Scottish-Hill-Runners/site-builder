import type { RasterDEMSourceSpecification, RasterSourceSpecification } from 'maplibre-gl';

function proxyOrigin(configuredProxy: string, variable: string): string {
  let proxy: URL;
  try {
    proxy = new URL(configuredProxy);
  } catch {
    throw new Error(`${variable} must be an absolute HTTPS origin`);
  }
  if (
    (proxy.protocol !== 'https:' &&
      !(proxy.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(proxy.hostname))) ||
    proxy.username || proxy.password || proxy.pathname !== '/' || proxy.search || proxy.hash
  ) {
    throw new Error(`${variable} must be an absolute HTTPS origin`);
  }
  return proxy.origin;
}

export function getMapRasterSource(): RasterSourceSpecification & { tiles: [string] } {
  const configuredProxy = process.env.NEXT_PUBLIC_OS_TILE_PROXY_URL?.trim();
  const osKey = process.env.NEXT_PUBLIC_OS_MAPS_API_KEY ?? '';
  let tileUrl: string;

  if (configuredProxy) {
    tileUrl = `${proxyOrigin(configuredProxy, 'NEXT_PUBLIC_OS_TILE_PROXY_URL')}/tiles/{z}/{x}/{y}.png`;
  } else {
    tileUrl = osKey
      ? `https://api.os.uk/maps/raster/v1/zxy/Outdoor_3857/{z}/{x}/{y}.png?key=${osKey}`
      : 'https://tile.opentopomap.org/{z}/{x}/{y}.png';
  }

  const hasOs = Boolean(configuredProxy || osKey);
  return {
    type: 'raster',
    tiles: [tileUrl],
    tileSize: 256,
    attribution: hasOs
      ? '&copy; <a href="https://www.ordnancesurvey.co.uk">Ordnance Survey</a>'
      : '&copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    minzoom: hasOs ? 7 : 0,
    maxzoom: hasOs ? 20 : 17,
  };
}

export function getMapTerrainSource(): RasterDEMSourceSpecification | null {
  const configuredProxy = process.env.NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL?.trim();
  const maptilerKey = process.env.NEXT_PUBLIC_MAPTILER_KEY ?? '';
  if (configuredProxy) {
    return {
      type: 'raster-dem',
      tiles: [`${proxyOrigin(configuredProxy, 'NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL')}/terrain/{z}/{x}/{y}.png`],
      tileSize: 256,
      encoding: 'mapbox',
      minzoom: 0,
      maxzoom: 14,
      attribution: '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a>',
    };
  }
  if (!maptilerKey) return null;
  return {
    type: 'raster-dem',
    url: `https://api.maptiler.com/tiles/terrain-rgb/tiles.json?key=${maptilerKey}`,
    tileSize: 256,
    encoding: 'mapbox',
  };
}
