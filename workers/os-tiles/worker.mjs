const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'X-Content-Type-Options': 'nosniff',
};

function errorResponse(message, status, headers = {}) {
  return new Response(message, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store', ...headers },
  });
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = /^\/(tiles|terrain)\/(0|[1-9]\d?)\/(0|[1-9]\d{0,6})\/(0|[1-9]\d{0,6})\.png$/.exec(url.pathname);
    if (!match || url.search)
      return errorResponse('Not found', 404);

    const [, provider, zoom, x, y] = match;
    const z = Number(zoom);
    if (z < (provider === 'tiles' ? 7 : 0) || z > (provider === 'tiles' ? 20 : 14) ||
        Number(x) >= 2 ** z || Number(y) >= 2 ** z)
      return errorResponse('Not found', 404);

    if (request.method !== 'GET')
      return errorResponse('Method not allowed', 405, { Allow: 'GET' });

    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip)
      return errorResponse('Client address unavailable', 403);
    const apiKey = provider === 'tiles' ? env.OS_MAPS_API_KEY : env.MAPTILER_API_KEY;
    if (!apiKey || !env.TILE_RATE_LIMITER) {
      console.error(`${provider} tile proxy is not configured`);
      return errorResponse('Tile service unavailable', 503);
    }

    let allowed;
    try {
      ({ success: allowed } = await env.TILE_RATE_LIMITER.limit({ key: ip }));
    } catch {
      console.error('Tile rate limit check failed');
      return errorResponse('Tile service unavailable', 503);
    }
    if (!allowed)
      return errorResponse('Rate limit exceeded', 429, { 'Retry-After': '60' });

    let upstream;
    try {
      if (provider === 'tiles') {
        upstream = await fetch(
          `https://api.os.uk/maps/raster/v1/zxy/Outdoor_3857/${zoom}/${x}/${y}.png`,
          { headers: { key: apiKey }, redirect: 'manual' },
        );
      } else {
        const upstreamUrl = new URL(`https://api.maptiler.com/tiles/terrain-rgb/${zoom}/${x}/${y}.png`);
        upstreamUrl.searchParams.set('key', apiKey);
        upstream = await fetch(upstreamUrl.toString(), { redirect: 'manual' });
      }
    } catch {
      console.error(`${provider} tile request failed`);
      return errorResponse('Tile service unavailable', 502);
    }
    if (upstream.status !== 200 || !upstream.headers.get('content-type')?.toLowerCase().startsWith('image/png')) {
      console.error(`${provider} tile request returned ${upstream.status}`);
      return errorResponse('Tile service unavailable', 502);
    }

    const headers = new Headers(corsHeaders);
    for (const name of ['content-type', 'cache-control', 'expires', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: 200, headers });
  },
};

export default worker;
