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
  '1d', '5d', '7d', '60d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max',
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

      const params = new URLSearchParams({interval, range, includePrePost:'false'});
      const dated = url.searchParams.has('period1') || url.searchParams.has('period2');
      if (dated) {
        const start = url.searchParams.get('period1') || '';
        const end = url.searchParams.get('period2') || '';
        const days = interval === '1m' ? 8 : ['60m','1h'].includes(interval) ? 730 :
          interval.endsWith('m') ? 60 : 366 * 150;
        if (!/^-?\d{1,10}$/.test(start) || !/^-?\d{1,10}$/.test(end) ||
            +start < -2208988800 || +end > Date.now()/1000 + 300 ||
            +end <= +start || +end - +start > days * 86400) {
          return Response.json({error:'Invalid date window'}, {status:400, headers});
        }
        params.delete('range');
        params.set('period1', start);
        params.set('period2', end);
      }
      const path = '/v8/finance/chart/' + encodeURIComponent(symbol) + '?' + params;
      return forward(['https://query1.finance.yahoo.com' + path, 'https://query2.finance.yahoo.com' + path], headers, true, dated);
    }

    const match = url.pathname.match(/^\/api\/(upbit|bithumb)\/(ticker|candles\/(?:minutes\/(?:1|5|15|30|60|240)|days|weeks|months))$/);
    if (match) {
      const [, venue, path] = match;
      const markets = url.searchParams.get(path === 'ticker' ? 'markets' : 'market') || '';
      if (!/^KRW-[A-Z0-9]{1,12}(,KRW-[A-Z0-9]{1,12}){0,99}$/.test(markets))
        return new Response('Invalid market', {status:400, headers});
      return forward(['https://api.' + venue + '.com/v1/' + path + url.search], headers, false);
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  },
};

async function forward(urls, headers, yahoo, dated = false) {
  for (const url of urls) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(3500),
        headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', Accept: 'application/json' },
        cf: { cacheEverything:true, cacheTtlByStatus: {'200-299': yahoo ? 15 : 5, '400-599': -1} },
      });
      if (dated && response.status === 422) {
        const message = (await response.json())?.chart?.error?.description || '';
        if (/no data found for this date range/i.test(message))
          return Response.json({empty:true}, {headers});
      }
      if (!response.ok) continue;
      const data = await response.json();
      if (dated && data?.chart?.result?.[0]?.meta && !data.chart.result[0].timestamp?.length)
        return Response.json({empty:true}, {headers});
      if (yahoo ? !data?.chart?.result?.[0]?.timestamp?.length : !Array.isArray(data)) continue;
      return Response.json(data, {headers: {...headers, 'Cache-Control':'no-store'}});
    } catch {
      // Try the other Yahoo host on timeouts or invalid JSON.
    }
  }
  return Response.json({error:'Upstream unavailable'}, {status:502, headers:{...headers, 'Cache-Control':'no-store'}});
}
