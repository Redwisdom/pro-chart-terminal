import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import worker from '../cloudflare-worker/worker.js';

const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true}, server:{middlewareMode:true, hmr:false}});
const {resolveSymbolInfo, fetchMarketBars, fetchOlderMarketBars, fetchWatchlistQuotes} =
  await server.ssrLoadModule('/src/lib/marketData.ts');
await server.close();
const root = 'https://example.test';
const resolve = s => resolveSymbolInfo(s, []);

test('KRW candles use the selected venue, chronological order and local pagination convention', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(new URL(url));
    return Response.json(['01','00','00'].map(mm => ({
      market:'KRW-BTC', candle_date_time_utc:'2026-01-01T00:' + mm + ':00',
      opening_price:1, high_price:2, low_price:1, trade_price:2, candle_acc_trade_volume:3
    })));
  });
  for (const [symbol, venue, to] of [
    ['KRW-BTC','upbit','2026-01-01T00:00:00Z'],
    ['BITHUMB:BTCKRW','bithumb','2026-01-01T09:00:00']
  ]) {
    const info = resolve(symbol);
    const {bars,source} = await fetchMarketBars(info,'1m',root);
    assert.equal(source,venue);
    assert.equal(bars.length,2);
    assert.equal(bars[1].time - bars[0].time,60);
    await fetchOlderMarketBars(info,'1m',bars[0],source,root);
    assert.equal(urls.at(-1).pathname,'/api/' + venue + '/candles/minutes/1');
    assert.equal(urls.at(-1).searchParams.get('to'),to);
  }
});

test('US and Korean minute requests pass Worker validation and retry Yahoo on 429', async t => {
  const upstream = async url => {
    if (url.startsWith(root)) return worker.fetch(new Request(url));
    if (url.includes('query1.')) return new Response('',{status:429});
    assert.match(url,/query2.*(AAPL|005930.KS)/);
    const quote = {open:[2],high:[3],low:[1],close:[2]};
    return Response.json({chart:{result:[{timestamp:[123], indicators:{quote:[quote]}}]}});
  };
  t.mock.method(globalThis,'fetch',upstream);
  for (const s of ['AAPL','005930']) {
    for (const tf of ['1m','5m','15m','30m']) {
      const result = await fetchMarketBars(resolve(s),tf,root);
      assert.equal(result.bars[0].close,2);
    }
  }
});

test('failures never produce invented candles or quotes', async t => {
  t.mock.method(globalThis,'fetch',async () => new Response('',{status:503}));
  const stock = resolve('AAPL');
  assert.deepEqual((await fetchMarketBars(stock,'1d',root)).bars,[]);
  assert.deepEqual(await fetchWatchlistQuotes([stock],root),{});
});

test('empty saved settings follow the deployment default, custom URLs take priority', async () => {
  const vite = await createServer({configFile:false, optimizeDeps:{noDiscovery:true},
    server:{middlewareMode:true, hmr:false},
    define:{'import.meta.env.VITE_MARKET_PROXY_URL': JSON.stringify('https://default.example/')}});
  try {
    const {marketProxy} = await vite.ssrLoadModule('/src/lib/proxy.ts');
    assert.equal(marketProxy('  '),'https://default.example');
    assert.equal(marketProxy('https://custom.example/'),'https://custom.example');
  } finally { await vite.close(); }
});
