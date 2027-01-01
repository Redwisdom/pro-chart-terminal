export type MarketType = 'CRYPTO' | 'US' | 'KR';

export type TimeframeId =
  | '1m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '4h'
  | '12h'
  | '1d'
  | '1w'
  | '1M'
  | '1Y';

export type CandleType = 'candlestick' | 'heikin_ashi' | 'line' | 'area';

export type DrawingTool = 'crosshair' | 'trendline' | 'hline' | 'fib' | 'measure';

export type LayoutMode = '1' | '2h' | '2v' | '4';

export interface SymbolInfo {
  symbol: string;
  name: string;
  market: MarketType;
  basePrice: number;
  volatility: number;
  decimals: number;
  currency: string;
}

export interface BarData {
  time: number; // Unix timestamp in seconds (lightweight-charts UTCTimestamp)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type IndicatorType =
  | 'SMA'
  | 'SMMA'
  | 'EMA'
  | 'BB'
  | 'VWAP'
  | 'VOL'
  | 'RSI'
  | 'MACD'
  | 'CRS'
  | 'S1'
  | 'S4'
  | 'CUSTOM';

export interface IndicatorConfig {
  id: string;
  type: IndicatorType;
  name: string;
  overlay: boolean; // true = overlaid on main price chart, false = separate sub-pane
  enabled: boolean;
  color: string;
  period?: number;
  mult?: number;
  fast?: number;
  slow?: number;
  signal?: number;
  formula?: string; // for CUSTOM indicators
  strategyPreset?: string; // for S1, CRS(S2/Hybrid), S4 strategy modes
  allowShort?: boolean; // true = 양방향(롱/숏), false = 롱 전용
  custom?: boolean;
}

export interface DrawingPoint {
  time: number; // Unix timestamp in seconds
  price: number;
}

export interface DrawingItem {
  id: string;
  type: 'trendline' | 'hline' | 'fib' | 'measure';
  p1: DrawingPoint;
  p2?: DrawingPoint;
  color: string;
}

export interface ChartPaneConfig {
  id: string;
  symbol: string;
  timeframe: TimeframeId;
  candleType: CandleType;
  indicators: IndicatorConfig[];
  drawings: DrawingItem[];
}

export interface WatchlistQuote {
  symbol: string;
  price: number;
  changePct: number;
  source: 'binance' | 'proxy' | 'upbit' | 'bithumb';
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppSettings {
  proxyUrl: string; // Cloudflare Worker URL for US/KR stocks
  theme: ThemeMode;
  syncCrosshair: boolean;
  showWatchlist: boolean;
}

export interface PersistedWorkspace {
  version: number;
  layout: LayoutMode;
  activePaneId: string;
  panes: ChartPaneConfig[];
  watchlist: SymbolInfo[];
  settings: AppSettings;
}

export const TIMEFRAMES: { id: TimeframeId; label: string; seconds: number; binance?: string }[] = [
  { id: '1m', label: '1분', seconds: 60, binance: '1m' },
  { id: '5m', label: '5분', seconds: 300, binance: '5m' },
  { id: '15m', label: '15분', seconds: 900, binance: '15m' },
  { id: '30m', label: '30분', seconds: 1800, binance: '30m' },
  { id: '1h', label: '1시간', seconds: 3600, binance: '1h' },
  { id: '4h', label: '4시간', seconds: 14400, binance: '4h' },
  { id: '12h', label: '12시간', seconds: 43200, binance: '12h' },
  { id: '1d', label: '1일', seconds: 86400, binance: '1d' },
  { id: '1w', label: '1주', seconds: 604800, binance: '1w' },
  { id: '1M', label: '1달', seconds: 2592000, binance: '1M' },
  { id: '1Y', label: '1년', seconds: 31536000 },
];

export const DEFAULT_SYMBOLS: SymbolInfo[] = [
  { symbol: 'BTCUSDT', name: 'Bitcoin / Tether', market: 'CRYPTO', basePrice: 96400, volatility: 0.014, decimals: 2, currency: '$' },
  { symbol: 'BTCKRW', name: '비트코인 (업비트)', market: 'CRYPTO', basePrice: 140000000, volatility: 0.014, decimals: 0, currency: '₩' },
  { symbol: 'BITHUMB:BTCKRW', name: '비트코인 (빗썸)', market: 'CRYPTO', basePrice: 140000000, volatility: 0.014, decimals: 0, currency: '₩' },
  { symbol: 'ETHUSDT', name: 'Ethereum / Tether', market: 'CRYPTO', basePrice: 3420, volatility: 0.018, decimals: 2, currency: '$' },
  { symbol: 'ETHKRW', name: '이더리움 (업비트)', market: 'CRYPTO', basePrice: 4950000, volatility: 0.018, decimals: 0, currency: '₩' },
  { symbol: 'SOLUSDT', name: 'Solana / Tether', market: 'CRYPTO', basePrice: 218, volatility: 0.024, decimals: 2, currency: '$' },
  { symbol: 'XRPUSDT', name: 'Ripple / Tether', market: 'CRYPTO', basePrice: 2.38, volatility: 0.022, decimals: 4, currency: '$' },
  { symbol: 'AAPL', name: 'Apple Inc.', market: 'US', basePrice: 234.5, volatility: 0.011, decimals: 2, currency: '$' },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', market: 'US', basePrice: 142.8, volatility: 0.021, decimals: 2, currency: '$' },
  { symbol: 'TSLA', name: 'Tesla Inc.', market: 'US', basePrice: 368.2, volatility: 0.026, decimals: 2, currency: '$' },
  { symbol: 'MSFT', name: 'Microsoft Corp.', market: 'US', basePrice: 446.0, volatility: 0.010, decimals: 2, currency: '$' },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF', market: 'US', basePrice: 604.2, volatility: 0.007, decimals: 2, currency: '$' },
  { symbol: '005930.KS', name: '삼성전자 (Samsung Elec)', market: 'KR', basePrice: 58400, volatility: 0.013, decimals: 0, currency: '₩' },
  { symbol: '000660.KS', name: 'SK하이닉스 (SK Hynix)', market: 'KR', basePrice: 194500, volatility: 0.020, decimals: 0, currency: '₩' },
  { symbol: '035420.KS', name: 'NAVER (네이버)', market: 'KR', basePrice: 208500, volatility: 0.016, decimals: 0, currency: '₩' },
  { symbol: '005380.KS', name: '현대차 (Hyundai Motor)', market: 'KR', basePrice: 219000, volatility: 0.015, decimals: 0, currency: '₩' },
];

export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  { id: 's1', type: 'S1', name: 'S1: SMMA7/MA50 전략', period: 7, slow: 50, overlay: true, enabled: false, color: '#38bdf8', strategyPreset: 'atr_slope', allowShort: true },
  { id: 'ma20', type: 'SMA', name: 'MA 20', period: 20, overlay: true, enabled: true, color: '#f59e0b' },
  { id: 'ma60', type: 'SMA', name: 'MA 60', period: 60, overlay: true, enabled: true, color: '#3b82f6' },
  { id: 'ema12', type: 'EMA', name: 'EMA 12', period: 12, overlay: true, enabled: false, color: '#a855f7' },
  { id: 'bb', type: 'BB', name: 'Bollinger Bands', period: 20, mult: 2, overlay: true, enabled: false, color: '#06b6d4' },
  { id: 'vwap', type: 'VWAP', name: 'VWAP', overlay: true, enabled: false, color: '#ec4899' },
  { id: 'vol', type: 'VOL', name: '거래량 (Volume)', overlay: true, enabled: true, color: '#64748b' },
  { id: 'crs', type: 'CRS', name: 'S2: CRS (365, 90)', period: 365, signal: 90, overlay: false, enabled: true, color: '#10b981', strategyPreset: 's2_only', allowShort: false },
  { id: 's4', type: 'S4', name: 'S4: 4 Stochastics 리본', overlay: false, enabled: false, color: '#d946ef', strategyPreset: 'm2', allowShort: false },
  { id: 'rsi', type: 'RSI', name: 'RSI (14)', period: 14, overlay: false, enabled: true, color: '#a855f7' },
  { id: 'macd', type: 'MACD', name: 'MACD (12,26,9)', fast: 12, slow: 26, signal: 9, overlay: false, enabled: true, color: '#3b82f6' },
];
