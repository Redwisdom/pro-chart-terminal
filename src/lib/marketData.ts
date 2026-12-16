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
  source: 'binance' | 'proxy' | 'sim';
  note?: string;
}

export function resolveSymbolInfo(symbol: string, watchlist: SymbolInfo[]): SymbolInfo {
  const upper = symbol.trim().toUpperCase();
  const existing =
    watchlist.find(s => s.symbol.toUpperCase() === upper) ||
    DEFAULT_SYMBOLS.find(s => s.symbol.toUpperCase() === upper);
  if (existing) return existing;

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
// DETERMINISTIC SIMULATED DATA FALLBACK
// =========================================================================
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSimulatedBars(info: SymbolInfo, tfId: TimeframeId, count = 1000): BarData[] {
  const tf = TIMEFRAMES.find(t => t.id === tfId) || TIMEFRAMES[4];
  const rng = mulberry32(hashSeed(`${info.symbol}_${tf.id}`));
  const step = tf.seconds;
  const nowSec = Math.floor(Date.now() / 1000);
  const endTs = Math.floor(nowSec / step) * step;

  const tfScale = Math.sqrt(Math.max(step / 3600, 0.05));
  const sigma = info.volatility * Math.min(tfScale, 6);

  let price = info.basePrice * (0.76 + rng() * 0.36);
  let trend = (rng() - 0.48) * 0.002;
  const raw: BarData[] = [];

  for (let i = 0; i < count; i++) {
    if (i % 30 === 0) trend = (rng() - 0.48) * 0.003;
    const shock = (rng() + rng() + rng() - 1.5) * sigma;
    const open = price;
    const close = Math.max(open * (1 + trend + shock), info.basePrice * 0.05);
    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);
    const high = bodyMax * (1 + rng() * sigma * 0.6);
    const low = Math.max(bodyMin * (1 - rng() * sigma * 0.6), info.basePrice * 0.01);
    const baseVol = info.market === 'CRYPTO' ? 450 : info.market === 'KR' ? 180000 : 1200000;
    const volume = Math.round(baseVol * (0.4 + rng() * 1.8) * (1 + Math.abs(shock) * 16));
    raw.push({
      time: endTs - (count - 1 - i) * step,
      open,
      high,
      low,
      close,
      volume,
    });
    price = close;
  }

  const ratio = info.basePrice / raw[raw.length - 1].close;
  return raw.map(b => ({
    time: b.time,
    open: Number((b.open * ratio).toFixed(info.decimals)),
    high: Number((b.high * ratio).toFixed(info.decimals)),
    low: Number((b.low * ratio).toFixed(info.decimals)),
    close: Number((b.close * ratio).toFixed(info.decimals)),
    volume: b.volume,
  }));
}

function generateOlderSimulatedBars(
  info: SymbolInfo,
  tfId: TimeframeId,
  oldestBar: BarData,
  count = 500
): BarData[] {
  const tf = TIMEFRAMES.find(t => t.id === tfId) || TIMEFRAMES[4];
  const step = tf.seconds;
  const rng = mulberry32(hashSeed(`${info.symbol}_${tf.id}_${oldestBar.time}`));
  const tfScale = Math.sqrt(Math.max(step / 3600, 0.05));
  const sigma = info.volatility * Math.min(tfScale, 6);

  const out: BarData[] = [];
  let nextClose = oldestBar.open;
  for (let i = 1; i <= count; i++) {
    const shock = (rng() + rng() + rng() - 1.5) * sigma;
    const close = nextClose;
    const open = Math.max(close / (1 + shock), info.basePrice * 0.02);
    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);
    const high = bodyMax * (1 + rng() * sigma * 0.55);
    const low = Math.max(bodyMin * (1 - rng() * sigma * 0.55), info.basePrice * 0.01);
    const baseVol = info.market === 'CRYPTO' ? 450 : info.market === 'KR' ? 180000 : 1200000;
    const volume = Math.round(baseVol * (0.4 + rng() * 1.8));
    out.push({
      time: oldestBar.time - i * step,
      open: Number(open.toFixed(info.decimals)),
      high: Number(high.toFixed(info.decimals)),
      low: Number(low.toFixed(info.decimals)),
      close: Number(close.toFixed(info.decimals)),
      volume,
    });
    nextClose = open;
  }
  return out.reverse();
}

// =========================================================================
// BAR AGGREGATION (e.g. 1M -> 1Y, 1h -> 4h / 12h for Yahoo)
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
function mapYahooParams(tfId: TimeframeId): { interval: string; range: string; aggregate?: '4h' | '12h' | '1Y' } {
  switch (tfId) {
    case '1m': return { interval: '1m', range: '7d' };
    case '5m': return { interval: '5m', range: '60d' };
    case '15m': return { interval: '15m', range: '60d' };
    case '30m': return { interval: '30m', range: '60d' };
    case '1h': return { interval: '60m', range: '2y' };
    case '4h': return { interval: '60m', range: '2y', aggregate: '4h' };
    case '12h': return { interval: '60m', range: '2y', aggregate: '12h' };
    case '1d': return { interval: '1d', range: '10y' };
    case '1w': return { interval: '1wk', range: 'max' };
    case '1M': return { interval: '1mo', range: 'max' };
    case '1Y': return { interval: '1mo', range: 'max', aggregate: '1Y' };
  }
}

async function fetchYahooViaProxy(
  proxyUrl: string,
  symbol: string,
  tfId: TimeframeId
): Promise<BarData[] | null> {
  const cleanProxy = proxyUrl.trim().replace(/\/+$/, '');
  if (!cleanProxy) return null;
  const params = mapYahooParams(tfId);
  const url = `${cleanProxy}/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${params.interval}&range=${params.range}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    const timestamps: number[] = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    if (!timestamps.length || !quote) return null;

    const bars: BarData[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const o = quote.open?.[i];
      const h = quote.high?.[i];
      const l = quote.low?.[i];
      const c = quote.close?.[i];
      const v = quote.volume?.[i] ?? 0;
      if (o == null || h == null || l == null || c == null) continue;
      bars.push({ time: timestamps[i], open: o, high: h, low: l, close: c, volume: v });
    }
    if (!bars.length) return null;

    if (params.aggregate === '4h') return aggregateBarsBySeconds(bars, 14400);
    if (params.aggregate === '12h') return aggregateBarsBySeconds(bars, 43200);
    if (params.aggregate === '1Y') return aggregateBarsByYear(bars);
    return bars;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

// =========================================================================
// UNIFIED ENTRY POINT + INFINITE HISTORY BACKFILL
// =========================================================================
export async function fetchMarketBars(
  info: SymbolInfo,
  tfId: TimeframeId,
  proxyUrl: string
): Promise<FetchBarsResult> {
  if (info.market === 'CRYPTO') {
    const live = await fetchBinanceBars(info.symbol, tfId);
    if (live && live.length > 0) {
      return { bars: live, source: 'binance' };
    }
  } else if (proxyUrl.trim()) {
    const stockBars = await fetchYahooViaProxy(proxyUrl, info.symbol, tfId);
    if (stockBars && stockBars.length > 0) {
      return { bars: stockBars, source: 'proxy' };
    }
    return {
      bars: generateSimulatedBars(info, tfId, 1000),
      source: 'sim',
      note: '프록시 응답 실패 — 시뮬레이션 데이터로 표시 중',
    };
  }

  return {
    bars: generateSimulatedBars(info, tfId, 1000),
    source: 'sim',
    note:
      info.market === 'CRYPTO'
        ? 'Binance API 연결 불가 — 시뮬레이션 데이터 표시 중'
        : '설정에서 Cloudflare Worker 프록시 URL을 입력하면 실데이터가 연동됩니다',
  };
}

export async function fetchOlderMarketBars(
  info: SymbolInfo,
  tfId: TimeframeId,
  oldestBar: BarData,
  source: 'binance' | 'proxy' | 'sim'
): Promise<BarData[]> {
  if (source === 'binance' && tfId !== '1Y') {
    const older = await fetchBinanceBars(info.symbol, tfId, oldestBar.time * 1000 - 1);
    if (!older || older.length === 0) return [];
    return older.filter(b => b.time < oldestBar.time);
  }
  if (source === 'sim') {
    return generateOlderSimulatedBars(info, tfId, oldestBar, 500);
  }
  // Yahoo Finance already fetches maximum supported range on initial load
  return [];
}

// =========================================================================
// WATCHLIST QUOTES FETCHER
// =========================================================================
export async function fetchWatchlistQuotes(
  symbols: SymbolInfo[],
  proxyUrl: string
): Promise<Record<string, WatchlistQuote>> {
  const quotes: Record<string, WatchlistQuote> = {};

  // 1) Crypto via Binance 24hr ticker
  const cryptoSyms = symbols.filter(s => s.market === 'CRYPTO');
  if (cryptoSyms.length > 0) {
    try {
      const symParam = encodeURIComponent(JSON.stringify(cryptoSyms.map(s => s.symbol)));
      const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symParam}`);
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr)) {
          for (const item of arr) {
            quotes[item.symbol] = {
              symbol: item.symbol,
              price: parseFloat(item.lastPrice),
              changePct: parseFloat(item.priceChangePercent),
              source: 'binance',
            };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // 2) US & KR Stocks via Cloudflare Worker Proxy
  const stockSyms = symbols.filter(s => s.market !== 'CRYPTO');
  const cleanProxy = proxyUrl.trim().replace(/\/+$/, '');
  if (stockSyms.length > 0 && cleanProxy) {
    await Promise.all(
      stockSyms.map(async s => {
        try {
          const res = await fetch(
            `${cleanProxy}/api/yahoo/chart?symbol=${encodeURIComponent(s.symbol)}&interval=1d&range=5d`
          );
          if (!res.ok) return;
          const json = await res.json();
          const meta = json?.chart?.result?.[0]?.meta;
          if (meta?.regularMarketPrice != null) {
            const price = Number(meta.regularMarketPrice);
            const prev = Number(meta.chartPreviousClose || meta.previousClose || price);
            const changePct = prev ? ((price - prev) / prev) * 100 : 0;
            quotes[s.symbol] = { symbol: s.symbol, price, changePct, source: 'proxy' };
          }
        } catch {
          // ignore
        }
      })
    );
  }

  // 3) Fill missing with simulated deterministic quotes
  for (const s of symbols) {
    if (!quotes[s.symbol]) {
      const rng = mulberry32(hashSeed(s.symbol + '_q'));
      const pct = (rng() - 0.46) * 5.2;
      quotes[s.symbol] = {
        symbol: s.symbol,
        price: Number((s.basePrice * (1 + pct / 100)).toFixed(s.decimals)),
        changePct: pct,
        source: 'sim',
      };
    }
  }
  return quotes;
}
