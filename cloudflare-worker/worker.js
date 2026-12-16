/**
 * Cloudflare Worker Proxy for Yahoo Finance (US & KR Stocks)
 *
 * Endpoints:
 *   GET /api/yahoo/chart?symbol=AAPL&interval=1d&range=1y
 *   GET /api/yahoo/chart?symbol=005930.KS&interval=60m&range=3mo
 */

const ALLOWED_INTERVALS = new Set([
  '1m', '2m', '5m', '15m', '30m', '60m', '90m', '1h', '1d', '5d', '1wk', '1mo', '3mo',
]);

const ALLOWED_RANGES = new Set([
  '1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max',
]);

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '*';
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'prochart-yahoo-proxy' }), {
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/api/yahoo/chart') {
      const symbol = (url.searchParams.get('symbol') || '').trim();
      const interval = (url.searchParams.get('interval') || '1d').trim();
      const range = (url.searchParams.get('range') || '1y').trim();

      if (!symbol || !/^[A-Za-z0-9.\-^=]{1,20}$/.test(symbol)) {
        return new Response(JSON.stringify({ error: 'Invalid symbol' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }
      if (!ALLOWED_INTERVALS.has(interval) || !ALLOWED_RANGES.has(range)) {
        return new Response(JSON.stringify({ error: 'Invalid interval or range' }), {
          status: 400,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      const upstream = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        symbol
      )}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;

      try {
        const resp = await fetch(upstream, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; ProChartTerminal/1.0)',
            Accept: 'application/json',
          },
          cf: {
            cacheTtl: interval.endsWith('m') ? 30 : 120,
            cacheEverything: true,
          },
        });

        const body = await resp.text();
        return new Response(body, {
          status: resp.status,
          headers: {
            ...headers,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${interval.endsWith('m') ? 30 : 120}`,
          },
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: 'Upstream fetch failed', detail: String(err) }), {
          status: 502,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  },
};
