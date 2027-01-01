import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import worker from '../cloudflare-worker/worker.js';

const server = await createServer({configFile:false, optimizeDeps:{noDiscovery:true}, server:{middlewareMode:true, hmr:false}});
const {computeS4Strategy,computeS2Strategy} = await server.ssrLoadModule('/src/lib/strategies.ts');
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
    return Response.json({chart:{result:[{timestamp:[Math.floor(Date.now()/1000)-120], indicators:{quote:[quote]}}]}});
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

test('date windows pass through Worker without range and use exclusive end, cached history and a terminal page', async t => {
  const calls = [];
  t.mock.method(globalThis,'fetch',async url => {
    if (url.startsWith(root)) return worker.fetch(new Request(url));
    const p = new URL(url).searchParams;
    calls.push(p);
    const end = Number(p.get('period2'));
    const timestamp = [end-86400,end-86400,end];
    const quote = {open:[2,2,2],high:[3,3,3],low:[1,1,1],close:[2,2,2]};
    return Response.json({chart:{result:[{timestamp, indicators:{quote:[quote]}}]}});
  });
  const info = resolve('005930');
  const {bars} = await fetchMarketBars(info,'1d',root);
  assert.equal(bars.length,1);
  const load = first => fetchOlderMarketBars(info,'1d',first,'proxy',root);
  const old = await load(bars[0]);
  assert.equal(old.length,1);
  assert.equal(calls[1].has('range'),false);
  assert.equal(Number(calls[1].get('period2')),bars[0].time);
  assert.ok(old[0].time < bars[0].time);
  assert.deepEqual(await load(bars[0]),old);
  assert.deepEqual(await load(old[0]),[]);
  assert.equal(calls.length,2);
});

test('invalid and excessive date windows are rejected',async () => {
  for (const params of ['period1=10','period1=10&period2=9','period1=0&period2=900000']) {
    const r = await worker.fetch(new Request(root+'/api/yahoo/chart?symbol=AAPL&interval=1m&'+params));
    assert.equal(r.status,400);
  }
});

test('S4 preserves full periods and exposes fast lines before D4', () => {
  const bars = Array.from({length:1175},(_,i)=>({time:i+1,open:2,high:3,low:1,close:2,volume:1}));
  const s4 = computeS4Strategy(bars,'view_only');
  for (const [line,count] of [[s4.k1,676],[s4.d3,694],[s4.d2,713],[s4.d1,831],[s4.d4,1175]]) {
    assert.equal(line.findIndex(value=>value!==null),count-1);
  }
});

test('CRS shades actual holdings including same-bar reversals and open positions', () => {
  const bars = [...Array(60).fill(100), 110, 115, 80, 75, 120].map((close,time) =>
    ({time,close,open:close,high:close,low:close,volume:1}));
  const run = (preset,short) => computeS2Strategy(bars,preset,short,4,2).holdings;
  assert.deepEqual(run('s2_only',true), [
    {from:60,to:62,side:'long'}, {from:62,to:64,side:'short'}, {from:64,to:65,side:'long'}
  ]);
  assert.deepEqual(run('s2_only',false), [
    {from:60,to:62,side:'long'}, {from:64,to:65,side:'long'}
  ]);
  assert.deepEqual(run('view_only',true),[]);
});
