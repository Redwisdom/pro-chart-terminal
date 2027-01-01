import {
  DEFAULT_SYMBOLS,
  TIMEFRAMES,
  type BarData,
  type SymbolInfo,
  type TimeframeId,
  type WatchlistQuote,
} from '../types/chart';

export interface FetchBarsResult {
  bars: BarData[];
  source: WatchlistQuote['source'] | 'offline';
  note?: string;
}

export function parseKrwCryptoBase(symbol: string): string | null {
  const upper = symbol.trim().toUpperCase().replace(/^(UPBIT|BITHUMB):/, "");
  if (/^KRW-[A-Z0-9]{1,12}$/.test(upper)) return upper.slice(4);
  if (/^[A-Z0-9]{1,12}KRW$/.test(upper) && upper !== 'USDKRW') return upper.slice(0, -3);
  return null;
}

export function getUnitLabel(info: SymbolInfo): string {
  if (info.currency === '₩') return 'KRW (₩)';
  if (info.market === 'CRYPTO') return 'USDT ($)';
  return 'USD ($)';
}

export function resolveSymbolInfo(symbol: string, watchlist: SymbolInfo[]): SymbolInfo {
  const upper = symbol.trim().toUpperCase();
  const existing =
    watchlist.find(s => s.symbol.toUpperCase() === upper) ||
    DEFAULT_SYMBOLS.find(s => s.symbol.toUpperCase() === upper);
  if (existing) return existing;

  const krwBase = parseKrwCryptoBase(upper);
  if (krwBase) {
    const bithumb = upper.startsWith('BITHUMB:');
    const normalized = (bithumb ? 'BITHUMB:' : '') + krwBase + 'KRW';
    const preset = DEFAULT_SYMBOLS.find(s => s.symbol === normalized);
    if (preset) return preset;
    return {
      symbol: normalized,
      name: krwBase + (bithumb ? " (빗썸)" : " (업비트)"),
      market: 'CRYPTO',
      basePrice: krwBase === 'BTC' ? 140000000 : krwBase === 'ETH' ? 4950000 : 150000,
      volatility: 0.018,
      decimals: ["BTC", "ETH"].includes(krwBase) ? 0 : 4,
      currency: '₩',
    };
  }

  const isKR = upper.endsWith('.KS') || upper.endsWith('.KQ') || /^\d{6}$/.test(upper);
  const isCrypto =
    upper.endsWith('USDT') ||
    upper.endsWith('USDC') ||
    upper.endsWith('BUSD') ||
    upper.endsWith('BTC') ||
    upper.endsWith('ETH');

  const normalized = /^\d{6}$/.test(upper) ? `${upper}.KS` : upper;
  return {
    symbol: normalized,
    name: `${normalized}`,
    market: isKR ? 'KR' : isCrypto ? 'CRYPTO' : 'US',
    basePrice: isKR ? 55000 : isCrypto ? 100 : 150,
    volatility: 0.016,
    decimals: isKR ? 0 : 2,
    currency: isKR ? '₩' : '$',
  };
}

// =========================================================================
function aggregateBarsByYear(bars: BarData[]): BarData[] {
  const map = new Map<number, BarData>();
  for (const b of bars) {
    const year = new Date(b.time * 1000).getUTCFullYear();
    const yearTs = Math.floor(Date.UTC(year, 0, 1) / 1000);
    const cur = map.get(yearTs);
    if (!cur) {
      map.set(yearTs, { ...b, time: yearTs });
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

function aggregateBarsBySeconds(bars: BarData[], bucketSeconds: number): BarData[] {
  const map = new Map<number, BarData>();
  for (const b of bars) {
    const bucket = Math.floor(b.time / bucketSeconds) * bucketSeconds;
    const cur = map.get(bucket);
    if (!cur) {
      map.set(bucket, { ...b, time: bucket });
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

// =========================================================================
// BINANCE PUBLIC REST + WEBSOCKET (CRYPTO)
// =========================================================================
async function fetchBinanceBars(
  symbol: string,
  tfId: TimeframeId,
  endTimeMs?: number
): Promise<BarData[] | null> {
  const tf = TIMEFRAMES.find(t => t.id === tfId);
  if (!tf) return null;
  const interval = tfId === '1Y' ? '1M' : tf.binance;
  if (!interval) return null;

  const limit = tfId === '1Y' ? 300 : 1000;
  let url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  if (endTimeMs != null) {
    url += `&endTime=${Math.floor(endTimeMs)}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const bars: BarData[] = data.map((k: unknown[]) => ({
      time: Math.floor(Number(k[0]) / 1000),
      open: parseFloat(String(k[1])),
      high: parseFloat(String(k[2])),
      low: parseFloat(String(k[3])),
      close: parseFloat(String(k[4])),
      volume: parseFloat(String(k[5])),
    }));
    return tfId === '1Y' ? aggregateBarsByYear(bars) : bars;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export function subscribeBinanceKline(
  symbol: string,
  tfId: TimeframeId,
  onBar: (bar: BarData) => void
): () => void {
  const tf = TIMEFRAMES.find(t => t.id === tfId);
  if (!tf?.binance) return () => {};
  const wsUrl = `wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${tf.binance}`;
  let ws: WebSocket | null = null;
  let closed = false;
  try {
    ws = new WebSocket(wsUrl);
    ws.onmessage = ev => {
      if (closed) return;
      try {
        const msg = JSON.parse(ev.data);
        const k = msg?.k;
        if (!k) return;
        onBar({
          time: Math.floor(Number(k.t) / 1000),
          open: parseFloat(k.o),
          high: parseFloat(k.h),
          low: parseFloat(k.l),
          close: parseFloat(k.c),
          volume: parseFloat(k.v),
        });
      } catch {
        // ignore parse errors
      }
    };
  } catch {
    // ignore WS errors
  }
  return () => {
    closed = true;
    try {
      ws?.close();
    } catch {
      // ignore
    }
  };
}

// =========================================================================
// YAHOO FINANCE VIA CLOUDFLARE WORKER PROXY (US & KR STOCKS)
// =========================================================================
const DAY = 86400;
const firstYear = -2208988800; // 1900-01-01
// A complete page reaches the provider limit even if its first day was a holiday.
const historyEnds = new WeakSet<BarData>();
const historyCache = new Map<string, {expires: number; bars: BarData[]}>();

function stockWindow(tf: TimeframeId, before?: number) {
  const now = Math.floor(Date.now() / 1000);
  const end = before ?? now;
  const day = Math.floor(end / DAY) * DAY;
  const minute = tf.endsWith('m');
  const hourly = tf.endsWith('h');
  const interval = minute ? tf : hourly ? '60m' : '1d';
  // Start at UTC midnight to keep both KRX and US sessions together.
  const limit = tf === '1m' ? 30 : minute ? 60 : hourly ? 730 : 0;
  const floor = limit ? now - limit * DAY + 120 : firstYear;
  let start = tf === '1m' ? day - 7 * DAY :
    before !== undefined ? floor : minute ? day - 30 * DAY : hourly ? day - 365 * DAY :
    Date.UTC(new Date(now * 1000).getUTCFullYear() - 10, 0, 1) / 1000;
  if (tf === '1w' && before === undefined) start -= ((new Date(start*1000).getUTCDay()+6)%7)*DAY;
  return {interval, start:Math.max(start, floor), end, floor};
}

// Aggregate daily bars into calendar periods without Yahoo's automatic interval changes.
// US and KR regular-session dates both coincide with the UTC date of the open.
function groupStockBars(bars: BarData[], tf: TimeframeId) {
  if (!['4h','12h','1w','1M','1Y'].includes(tf)) return bars;
  const out: BarData[] = [];
  let session = -Infinity;
  for (const b of bars) {
    const day = Math.floor(b.time / DAY) * DAY;
    if (session < day) session = b.time;
    const date = new Date(day * 1000);
    const time = tf === '1w' ? day - ((date.getUTCDay()+6)%7)*DAY :
      tf === '1M' || tf === '1Y' ? Date.UTC(date.getUTCFullYear(), tf === '1M' ? date.getUTCMonth() : 0, 1)/1000 :
      tf === '4h' && b.time >= session + 14400 ? session + 14400 : session;
    const last = out[out.length-1];
    if (last?.time === time) {
      last.high = Math.max(last.high,b.high);
      last.low = Math.min(last.low,b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({...b,time});
  }
  return out;
}

async function stockPage(proxy: string, symbol: string, tf: TimeframeId,
  window: ReturnType<typeof stockWindow>, historical: boolean): Promise<BarData[]> {
  const {interval,start,end} = window;
  const params = new URLSearchParams({symbol,interval,period1:String(start),period2:String(end)});
  const url = proxy.trim().replace(/\/+$/, '') + '/api/yahoo/chart?' + params;
  const key = tf + url;
  const cached = historyCache.get(key);
  if (historical && cached && cached.expires > Date.now()) return cached.bars;
  const json = await requestJson(url);
  if (json.empty === true) return [];
  const row = json.chart.result[0];
  const q = row.indicators.quote[0];
  const unique = new Map<number,BarData>();
  for (const [i,time] of row.timestamp.entries()) {
    const open=q.open[i], high=q.high[i], low=q.low[i], close=q.close[i], volume=q.volume?.[i] ?? 0;
    if (![time,open,high,low,close,volume].every(Number.isFinite) || time < start || time >= end) continue;
    unique.set(time,{time,open,high,low,close,volume});
  }
  const bars = groupStockBars([...unique.values()].sort((a,b)=>a.time-b.time),tf);
  if (bars.length && (start === window.floor || row.meta?.firstTradeDate >= start)) historyEnds.add(bars[0]);
  if (historical && bars.length) {
    if (historyCache.size >= 24) historyCache.delete(historyCache.keys().next().value!);
    historyCache.set(key,{bars,expires:Date.now()+15*60*1000});
  }
  return bars;
}

async function fetchYahooViaProxy(proxy: string, symbol: string, tf: TimeframeId, before?: number) {
  let window = stockWindow(tf,before);
  while (window.start < window.end) {
    const bars = await stockPage(proxy,symbol,tf,window,before !== undefined);
    if (bars.length || window.start === window.floor) return bars;
    // A whole week can be empty during a holiday or trading suspension.
    window = stockWindow(tf,window.start);
  }
  return [];
}

export async function fetchMarketBars(
  info: SymbolInfo,
  tfId: TimeframeId,
  proxyUrl: string
): Promise<FetchBarsResult> {
  const base = parseKrwCryptoBase(info.symbol);
  if (base) {
    const source = exchange(info.symbol);
    const bars = await koreanBars(source, base, tfId, proxyUrl);
    if (bars.length) return { bars, source };
  } else if (info.market === 'CRYPTO') {
    const bars = await fetchBinanceBars(info.symbol, tfId);
    if (bars?.length) return { bars, source: 'binance' };
  } else {
    const bars = await fetchYahooViaProxy(proxyUrl, info.symbol, tfId).catch(() => null);
    if (bars?.length) return { bars, source: 'proxy', note: 'Yahoo Finance · 시세가 지연될 수 있습니다' };
  }
  return { bars: [], source: 'offline', note: !proxyUrl.trim() && info.market !== 'CRYPTO'
    ? '주식 조회 실패 · 설정에서 Worker URL을 확인하세요' : '시세 조회 실패 · 자동 재시도 중' };
}

function exchange(symbol: string) {
  return symbol.startsWith('BITHUMB:') ? 'bithumb' : 'upbit';
}

type Venue = ReturnType<typeof exchange>;
const pending = new Map<string, Promise<any>>();
let nextUpbit = 0;

// Upbit limits browser requests carrying Origin to one per ten seconds.
async function requestJson(url: string) {
  if (url.startsWith('https://api.upbit.com/')) {
    const delay = Math.max(0, nextUpbit - Date.now());
    nextUpbit = Date.now() + delay + 10100;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function koreanRequest(venue: Venue, path: string, proxy: string) {
  const direct = 'https://api.' + venue + '.com/v1/' + path;
  const root = proxy.trim().replace(/\/+$/, '');
  const useProxy = !!root || (typeof location !== 'undefined' && ['localhost','127.0.0.1'].includes(location.hostname));
  const url = useProxy ? root + '/api/' + venue + '/' + path : direct;
  if (!pending.has(url)) {
    pending.set(url, requestJson(url).catch(() => useProxy ? requestJson(direct) : null)
      .catch(() => null).finally(() => pending.delete(url)));
  }
  return pending.get(url)!;
}

async function koreanBars(venue: Venue, base: string, tf: TimeframeId, proxy: string, before?: number) {
  const intervals: Record<TimeframeId, string> = {
    '1m':'minutes/1', '5m':'minutes/5', '15m':'minutes/15', '30m':'minutes/30',
    '1h':'minutes/60', '4h':'minutes/240', '12h':'minutes/240',
    '1d':'days', '1w':'weeks', '1M':'months', '1Y':'months'
  };
  const params = new URLSearchParams({market: 'KRW-' + base, count:'200'});
  if (before) {
    // Bithumb interprets timezone-free timestamps as KST and rejects a Z suffix.
    const kst = venue === 'bithumb';
    const iso = new Date((before + (kst ? 32400 : 0)) * 1000).toISOString();
    params.set('to', iso.slice(0, 19) + (kst ? '' : 'Z'));
  }
  const rows = await koreanRequest(venue, 'candles/' + intervals[tf] + '?' + params, proxy);
  const unique = new Map<number, BarData>();
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (row?.market !== params.get('market')) continue;
    const time = Date.parse(row.candle_date_time_utc + 'Z') / 1000;
    const { opening_price: open, high_price: high, low_price: low, trade_price: close, candle_acc_trade_volume: volume } = row;
    if ([time,open,high,low,close,volume].every(Number.isFinite))
      unique.set(time, {time,open,high,low,close,volume});
  }
  const bars = [...unique.values()].sort((a,b) => a.time - b.time);
  if (tf === '12h') return aggregateBarsBySeconds(bars, 43200);
  if (tf === '1Y') {
    const offset = venue === 'bithumb' ? 32400 : 0;
    return aggregateBarsByYear(bars.map(b => ({...b, time:b.time + offset})))
      .map(b => ({...b, time:b.time - offset}));
  }
  return bars;
}

export async function fetchOlderMarketBars(info: SymbolInfo, tf: TimeframeId, oldest: BarData,
  source: FetchBarsResult['source'], proxy: string): Promise<BarData[]> {
  if (source === 'proxy' && historyEnds.has(oldest)) return [];
  if (source === 'proxy') return fetchYahooViaProxy(proxy, info.symbol, tf, oldest.time);
  if (tf === '1Y') return [];
  if (source === 'binance') return await fetchBinanceBars(info.symbol, tf, oldest.time * 1000 - 1) ?? [];
  const base = parseKrwCryptoBase(info.symbol);
  if (base && (source === 'upbit' || source === 'bithumb'))
    return koreanBars(source, base, tf, proxy, oldest.time);
  return [];
}

export async function fetchWatchlistQuotes(symbols: SymbolInfo[], proxyUrl: string,
  publish?: (data: Record<string, WatchlistQuote>) => void) {
  const quotes: Record<string, WatchlistQuote> = {};
  const root = proxyUrl.trim().replace(/\/+$/, '');
  const crypto = symbols.filter(s => s.market === 'CRYPTO');
  const binance = crypto.filter(s => !parseKrwCryptoBase(s.symbol)).map(s => s.symbol);
  const jobs = symbols.filter(s => s.market !== 'CRYPTO').map(async ({symbol}) => {
    const json = await requestJson(root + '/api/yahoo/chart?symbol=' + encodeURIComponent(symbol) + '&interval=1d&range=5d');
    const result = json.chart.result[0];
    const price = result.meta.regularMarketPrice;
    const closes = result.indicators.quote[0].close.filter(Number.isFinite);
    const prev = result.meta.previousClose ?? closes.at(-2);
    if (Number.isFinite(price) && prev > 0)
      quotes[symbol] = {symbol, price, changePct: (price / prev - 1) * 100, source:'proxy'};
  });
  if (binance.length) jobs.push((async () => {
    const rows = await requestJson('https://api.binance.com/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(binance)));
    for (const row of rows) quotes[row.symbol] = {symbol:row.symbol, price:+row.lastPrice, changePct:+row.priceChangePercent, source:'binance'};
  })());
  for (const source of ['upbit', 'bithumb'] as const) {
    const group = crypto.filter(s => parseKrwCryptoBase(s.symbol) && exchange(s.symbol) === source);
    if (!group.length) continue;
    jobs.push((async () => {
      const markets = group.map(s => 'KRW-' + parseKrwCryptoBase(s.symbol));
      const rows = await koreanRequest(source, 'ticker?markets=' + markets.join(','), root);
      for (const row of rows ?? []) {
        const symbol = group[markets.indexOf(row.market)]?.symbol;
        if (symbol && Number.isFinite(row.trade_price) && Number.isFinite(row.signed_change_rate))
          quotes[symbol] = {symbol, price:row.trade_price, changePct:row.signed_change_rate * 100, source};
      }
    })());
  }
  await Promise.allSettled(jobs.map(job => job.then(() => publish?.({...quotes}))));
  return quotes;
}
