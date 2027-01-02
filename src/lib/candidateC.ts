import type { BarData } from '../types/chart';
import { calcCRS, calcSMA } from './indicators';
import { calcATR, type S2Result } from './strategies';

export const STEP = 14400;
export type Futures = Map<number, number>;

export async function loadFutures(symbol: string, first: number, end: number, signal: AbortSignal, cache: Futures) {
  for (let start = first; start < end;) {
    if (cache.has(start)) { start += STEP; continue; }
    let until = start + STEP;
    while (until < end && until < start + STEP * 1000 && !cache.has(until)) until += STEP;
    const query = new URLSearchParams({symbol, interval:'4h', startTime:String(start*1000),
      endTime:String(until*1000-1), limit:'1000'});
    const res = await fetch('https://fapi.binance.com/fapi/v1/klines?' + query,
      {signal: AbortSignal.any([signal, AbortSignal.timeout(12000)])});
    if (!res.ok) throw Error('선물 시세 요청 실패');
    const rows = await res.json();
    for (const row of rows) {
      const time = +row[0]/1000;
      if (time >= start && time < until && +row[4] > 0 && Number.isFinite(+row[4])) cache.set(time, +row[4]);
    }
    start = until;
  }
}

export function candidateC(bars: BarData[], symbol: string, allowShort: boolean, prices: Futures,
  message = ''): S2Result {
  const result: S2Result = {crs:[], signal:[], holdings:[], signals:[], status:null};
  const wait = (detail: string): S2Result => ({...result, status:{tag:'S2 ATR C',pos:'FLAT',detail}});
  if (message) return wait(message);
  // The next spot candle confirms the preceding candle. Never substitute spot for futures.
  const closed = bars.slice(0,-1);
  const closes = closed.map(b => prices.get(b.time) ?? NaN);
  if (closed.some((b,i) => bars[i+1].time !== b.time + STEP || !Number.isFinite(closes[i])))
    return wait('현물·선물 봉 누락');
  const {crs,signal} = calcCRS(closes,365,90);
  Object.assign(result,{crs,signal});
  const ma = calcSMA(closes,50), atr = calcATR(closed,14);
  const btc = symbol === 'BTCUSDT';
  let raw = 0, lock = 0, pos = 0, sold = false;
  let entry = 0, peak = 0, stop: number | null = null;
  result.stop = [];
  result.target = ma.map(m => m == null ? null : m * 0.9);
  for (const [i,b] of closed.entries()) {
    const risk = crs[i], ema = signal[i];
    result.stop[i] = null;
    if (risk == null || ema == null) continue;
    const prior = raw;
    if (raw*risk <= 0) raw = 0;
    if (!raw) {
      if (risk >= 50 && risk > ema) raw = 1;
      else if (allowShort && risk <= -50 && risk < ema) raw = -1;
    }
    if (raw !== lock) lock = 0;
    if (prior !== 1 || raw !== 1) {
      entry = peak = 0;
      stop = null;
      sold = false;
    }
    let exit = 'S2 ATR C 청산';
    if (raw === -1 && !lock && closes[i] <= result.target[i]!) {
      if (prior === -1) exit = 'S2 ATR C 숏 TP 10%';
      lock = -1;
    }
    if (prior === 1 && raw === 1 && !sold) {
      entry ||= b.open * 1.0002;
      peak = Math.max(peak,b.high);
      if (peak / entry - 1 >= (btc ? .30 : .05)) {
        const level = peak - (btc ? 2 : 6) * atr[i]!;
        stop = Math.max(stop ?? level,level);
        result.stop[i] = stop;
        if (b.close <= stop) {
          sold = true;
          if (btc) result.signals.push({time:b.time,kind:'exit',label:'S2 ATR C 70% 청산',color:'#b45309'});
          else { exit = 'S2 ATR C 100% 청산'; lock = 1; }
        }
      }
    }
    const next = lock ? 0 : raw;
    if (next === pos) continue;
    if (pos) {
      result.holdings[result.holdings.length-1].to = i;
      result.signals.push({time:b.time,kind:'exit',label:exit,color:'#d97706'});
    }
    pos = next;
    if (pos) {
      const kind = pos > 0 ? 'long' : 'short';
      result.holdings.push({from:i,to:bars.length,side:kind});
      result.signals.push({time:b.time,kind,label:pos>0?'S2 ATR C 매수':'S2 ATR C 숏',color:pos>0?'#059669':'#dc2626'});
    }
  }
  result.status = {tag:'S2 ATR C',pos:pos>0?'LONG':pos<0?'SHORT':'FLAT',
    detail:signal.at(-1)==null?'워밍업 455봉':lock?'재진입 대기':sold?'30% 잔량':'4H 확정봉'};
  return result;
}
