import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
const vite = await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false}});
const {candidateC,loadFutures,STEP} = await vite.ssrLoadModule('/src/lib/candidateC.ts');
await vite.close();

function run(symbol, prices, allow=true, gap=false) {
  const closes = [...Array(455).fill(100),...prices,1];
  const bars = closes.map((_,i)=>({time:i*STEP,open:100,high:i===456?140:101,low:99,close:100,volume:1}));
  const map = new Map(closes.map((v,i)=>[i*STEP,v]));
  if(gap) map.delete(STEP);
  return candidateC(bars,symbol,allow,map);
}
test('BTC trims once and keeps the remainder until a confirmed reversal',()=>{
  const r=run('BTCUSDT',[102,102,102]);
  assert.deepEqual(r.signals.map(x=>x.label),['S2 ATR C 매수','S2 ATR C 70% 청산']);
  assert.equal(r.status.detail,'30% 잔량');
  assert.equal(r.holdings[0].to,459);
  assert.ok(r.stop[456]>100);
  const rev=run('BTCUSDT',[102,102,99]);
  assert.deepEqual(rev.signals.slice(-2).map(x=>x.kind),['exit','short']);
});
test('ETH fully exits and locks re-entry while raw direction persists',()=>{
  const r=run('ETHUSDT',[102,102,102,102]);
  assert.deepEqual(r.signals.map(x=>x.label),['S2 ATR C 매수','S2 ATR C 100% 청산']);
  assert.equal(r.status.pos,'FLAT');
  assert.equal(r.holdings[0].to,456);
});
test('short TP, immediate lock, long-only and missing futures',()=>{
  assert.deepEqual(run('BTCUSDT',[99,80,99]).signals.map(x=>x.label),['S2 ATR C 숏','S2 ATR C 숏 TP 10%']);
  assert.equal(run('BTCUSDT',[80,99]).signals.length,0);
  assert.equal(run('BTCUSDT',[99,80],false).signals.length,0);
  assert.equal(run('BTCUSDT',[102],true,true).signals.length,0);
});
test('futures pages exclude live bar and cache closed bars',async t=>{
  const cache=new Map();
  let calls=0;
  t.mock.method(globalThis,'fetch',async url=>{
    const q=new URL(url).searchParams;
    const start=Number(q.get('startTime')), end=Number(q.get('endTime'))+1;
    calls++;
    return Response.json(Array.from({length:(end-start)/STEP/1000},(_,i)=>[start+i*STEP*1000,0,0,0,105]));
  });
  for(let i=0;i<2;i++) await loadFutures('BTCUSDT',0,1002*STEP,new AbortController().signal,cache);
  assert.equal(calls,2);
  assert.equal(cache.size,1002);
  assert.ok(!cache.has(1002*STEP));
});
