import { candidateC, loadFutures, type Futures } from '../lib/candidateC';
import { createCrsBackground } from '../lib/crsBackground';
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  TIMEFRAMES,
  type BarData,
  type ChartPaneConfig,
  type DrawingItem,
  type DrawingPoint,
  type DrawingTool,
  type IndicatorConfig,
  type SymbolInfo,
} from '../types/chart';
import {
  calcBB,
  calcEMA,
  calcMACD,
  calcRSI,
  calcSMA,
  calcSMMA,
  calcVWAP,
  computeHeikinAshi,
  evaluateCustomFormula,
} from '../lib/indicators';
import {
  computeS1Strategy,
  computeS2Strategy,
  computeS4Strategy,
  type S1Preset,
  type S2Preset,
  type S4Mode,
  type StrategySignalEvent,
  type StrategyStatusBadge,
} from '../lib/strategies';
import {
  fetchMarketBars,
  fetchOlderMarketBars,
  getUnitLabel,
  resolveSymbolInfo,
  type FetchBarsResult,
  subscribeBinanceKline,
} from '../lib/marketData';

interface ChartPanelProps {
  pane: ChartPaneConfig;
  isActive: boolean;
  isMulti: boolean;
  theme: 'dark' | 'light';
  proxyUrl: string;
  watchlist: SymbolInfo[];
  activeTool: DrawingTool;
  onSelectPane: () => void;
  onAddDrawing: (drawing: DrawingItem) => void;
  onToolFinished: () => void;
}

interface HudState {
  bar: BarData | null;
  source: FetchBarsResult['source'];
  note?: string;
}

interface ManagedSeries {
  main: ISeriesApi<SeriesType>;
  markers: ISeriesMarkersPluginApi<Time>;
  vol?: ISeriesApi<'Histogram'>;
  overlays: Map<
    string,
    {
      ind: IndicatorConfig;
      series: ISeriesApi<'Line'>[];
    }
  >;
  subPanes: Map<
    string,
    {
      ind: IndicatorConfig;
      line?: ISeriesApi<'Line'>;
      macd?: {
        hist: ISeriesApi<'Histogram'>;
        macd: ISeriesApi<'Line'>;
        signal: ISeriesApi<'Line'>;
      };
      crs?: {
        stop?: ISeriesApi<'Line'>;
        target?: ISeriesApi<'Line'>;
        background: ReturnType<typeof createCrsBackground>;
        main: ISeriesApi<'Line'>;
        signal: ISeriesApi<'Line'>;
      };
      s4?: {
        k1: ISeriesApi<'Line'>;
        d1: ISeriesApi<'Line'>;
        d2: ISeriesApi<'Line'>;
        d3: ISeriesApi<'Line'>;
        d4: ISeriesApi<'Line'>;
      };
    }
  >;
}

const FIB_LEVELS = [
  { ratio: 0, color: '#94a3b8' },
  { ratio: 0.236, color: '#ef4444' },
  { ratio: 0.382, color: '#f59e0b' },
  { ratio: 0.5, color: '#10b981' },
  { ratio: 0.618, color: '#3b82f6' },
  { ratio: 0.786, color: '#a855f7' },
  { ratio: 1, color: '#94a3b8' },
];

const MAX_HISTORY_BARS = 15000;

export const ChartPanel: React.FC<ChartPanelProps> = ({
  pane,
  isActive,
  isMulti,
  theme,
  proxyUrl,
  watchlist,
  activeTool,
  onSelectPane,
  onAddDrawing,
  onToolFinished,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const managedRef = useRef<ManagedSeries | null>(null);

  const rawBarsRef = useRef<BarData[]>([]);
  const displayBarsRef = useRef<BarData[]>([]);
  const barMapRef = useRef<Map<number, BarData>>(new Map());
  const sourceRef = useRef<FetchBarsResult['source']>('offline');
  const generation = useRef(0);
  const hasInitialRangeRef = useRef(false);
  const retryAfter = useRef(0);
  const [historyError, setHistoryError] = useState(false);
  const s4Enabled = pane.indicators.some(i => i.type === 'S4' && i.enabled);
  const loadingOlderRef = useRef(false);
  const hasMoreHistoryRef = useRef(true);
  const pendingPrependShiftRef = useRef(0);

  const [bars, setBars] = useState<BarData[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hud, setHud] = useState<HudState>({ bar: null, source: 'offline' });
  const [strategyBadges, setStrategyBadges] = useState<StrategyStatusBadge[]>([]);
  const [pendingPoint, setPendingPoint] = useState<DrawingPoint | null>(null);
  const [hoverPoint, setHoverPoint] = useState<DrawingPoint | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  const symbolInfo = useMemo(
    () => resolveSymbolInfo(pane.symbol, watchlist),
    [pane.symbol, watchlist]
  );

  const s4Stock = s4Enabled && symbolInfo.market !== 'CRYPTO';
  const unitLabel = useMemo(() => getUnitLabel(symbolInfo), [symbolInfo]);

  const tfLabel = useMemo(
    () => TIMEFRAMES.find(t => t.id === pane.timeframe)?.label ?? pane.timeframe,
    [pane.timeframe]
  );

  const formatPrice = useCallback(
    (v: number) =>
      `${symbolInfo.currency}${v.toLocaleString('en-US', {
        minimumFractionDigits: symbolInfo.decimals,
        maximumFractionDigits: symbolInfo.decimals,
      })}`,
    [symbolInfo.currency, symbolInfo.decimals]
  );

  // Helper: sync all series data in-place WITHOUT recreating the chart or resetting zoom
  const useC = pane.indicators.some(i => i.enabled && i.type === 'CRS' && i.strategyPreset === 'candidate_c');
  const eligible = useC && pane.timeframe === '4h' && pane.candleType === 'candlestick'
    && ['BTCUSDT','ETHUSDT'].includes(pane.symbol);
  const futures = useRef<{symbol:string; prices:Futures; message:string}>({symbol:'', prices:new Map(), message:''});
  const [revision, refreshC] = useState(0);
  const first = bars[0]?.time, end = bars.at(-1)?.time;
  useEffect(() => {
    if (!eligible || !first || !end || hud.source !== 'binance') return;
    const controller = new AbortController();
    const symbol = pane.symbol;
    if (futures.current.symbol !== symbol) futures.current = {symbol,prices:new Map(),message:''};
    const state = futures.current;
    let retry: number;
    const run = async () => {
      state.message = '선물 시세 수신 중';
      try {
        await loadFutures(symbol,first,end,controller.signal,state.prices);
        if (controller.signal.aborted) return;
        state.message = '';
        if (rawBarsRef.current.some(b => b.time < end && !state.prices.has(b.time))) throw Error();
      } catch {
        if (controller.signal.aborted) return;
        state.message = '선물 시세 누락 · 재시도 중';
        retry = window.setTimeout(run,30000);
      }
      refreshC(n => n+1);
    };
    void run();
    return () => { controller.abort(); clearTimeout(retry); };
  }, [eligible,first,end,pane.symbol,hud.source]);

  const syncSeriesData = useCallback(
    (nextBars: BarData[], resetRange: boolean, prependShift = 0) => {
      const chart = chartRef.current;
      const managed = managedRef.current;
      if (!chart || !managed || nextBars.length === 0) return;

      const prevRange = !resetRange && prependShift > 0
        ? chart.timeScale().getVisibleLogicalRange()
        : null;

      const disp = pane.candleType === 'heikin_ashi' ? computeHeikinAshi(nextBars) : nextBars;
      displayBarsRef.current = disp;
      barMapRef.current = new Map(disp.map(b => [b.time, b]));

      // 1. Main series
      if (pane.candleType === 'line' || pane.candleType === 'area') {
        managed.main.setData(disp.map(b => ({ time: b.time as UTCTimestamp, value: b.close })));
      } else {
        managed.main.setData(
          disp.map(b => ({
            time: b.time as UTCTimestamp,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          }))
        );
      }

      // 2. Volume
      if (managed.vol) {
        managed.vol.setData(
          disp.map(b => ({
            time: b.time as UTCTimestamp,
            value: b.volume,
            color: b.close >= b.open ? 'rgba(34,197,94,0.30)' : 'rgba(239,68,68,0.30)',
          }))
        );
      }

      const closes = nextBars.map(b => b.close);
      const toLineData = (arr: (number | null)[]) =>
        arr
          .map((v, i) =>
            v != null && isFinite(v) ? { time: nextBars[i].time as UTCTimestamp, value: v } : null
          )
          .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);

      const allSignals: StrategySignalEvent[] = [];
      const badges: StrategyStatusBadge[] = [];

      // 3. Overlay indicators
      for (const { ind, series } of managed.overlays.values()) {
        if (ind.type === 'SMA') {
          series[0]?.setData(toLineData(calcSMA(closes, ind.period ?? 20)));
        } else if (ind.type === 'SMMA') {
          series[0]?.setData(toLineData(calcSMMA(closes, ind.period ?? 7)));
        } else if (ind.type === 'EMA') {
          series[0]?.setData(toLineData(calcEMA(closes, ind.period ?? 12)));
        } else if (ind.type === 'VWAP') {
          series[0]?.setData(toLineData(calcVWAP(nextBars)));
        } else if (ind.type === 'BB') {
          const bb = calcBB(closes, ind.period ?? 20, ind.mult ?? 2);
          series[0]?.setData(toLineData(bb.upper));
          series[1]?.setData(toLineData(bb.mid));
          series[2]?.setData(toLineData(bb.lower));
        } else if (ind.type === 'S1') {
          const s1 = computeS1Strategy(
            nextBars,
            (ind.strategyPreset as S1Preset) || 'atr_slope',
            ind.allowShort ?? true,
            ind.period ?? 7,
            ind.slow ?? 50
          );
          series[0]?.setData(toLineData(s1.smma));
          series[1]?.setData(toLineData(s1.ma));
          series[2]?.setData(toLineData(s1.upperBand));
          series[3]?.setData(toLineData(s1.lowerBand));
          allSignals.push(...s1.signals);
          if (s1.status) badges.push(s1.status);
        } else if (ind.type === 'CUSTOM' && ind.formula) {
          const res = evaluateCustomFormula(ind.formula, nextBars);
          if (!res.error) series[0]?.setData(toLineData(res.values));
        }
      }

      // 4. Sub-pane indicators
      for (const entry of managed.subPanes.values()) {
        const { ind } = entry;
        if (ind.type === 'RSI' && entry.line) {
          entry.line.setData(toLineData(calcRSI(closes, ind.period ?? 14)));
        } else if (ind.type === 'MACD' && entry.macd) {
          const m = calcMACD(closes, ind.fast ?? 12, ind.slow ?? 26, ind.signal ?? 9);
          entry.macd.hist.setData(
            m.hist
              .map((v, i) =>
                v != null
                  ? {
                      time: nextBars[i].time as UTCTimestamp,
                      value: v,
                      color: v >= 0 ? 'rgba(34,197,94,0.55)' : 'rgba(239,68,68,0.55)',
                    }
                  : null
              )
              .filter((x): x is { time: UTCTimestamp; value: number; color: string } => x !== null)
          );
          entry.macd.macd.setData(toLineData(m.macd));
          entry.macd.signal.setData(toLineData(m.signal));
        } else if (ind.type === 'CRS' && entry.crs) {
          const preset = (ind.strategyPreset as S2Preset) || 's2_only';
          const data = futures.current;
          const s2 = preset === 'candidate_c'
            ? candidateC(nextBars,pane.symbol,!!ind.allowShort,data.prices,
              !eligible ? 'BTCUSDT·ETHUSDT 일반 4시간봉 전용'
              : sourceRef.current !== 'binance' ? '바이낸스 현물 필요'
              : data.symbol !== pane.symbol ? '선물 수신 중' : data.message)
            : computeS2Strategy(
            nextBars,
            preset,
            ind.allowShort ?? false,
            ind.period ?? 365,
            ind.signal ?? 90
          );
          entry.crs.stop?.setData((s2.stop ?? []).map((v,i) => v == null
            ? {time:nextBars[i].time as UTCTimestamp} : {time:nextBars[i].time as UTCTimestamp,value:v}));
          entry.crs.target?.setData(toLineData(s2.target ?? []));
          entry.crs.background.setHoldings(s2.holdings);
          entry.crs.main.setData(toLineData(s2.crs));
          entry.crs.signal.setData(toLineData(s2.signal));
          allSignals.push(...s2.signals);
          if (s2.status) badges.push(s2.status);
        } else if (ind.type === 'S4' && entry.s4) {
          const s4 = computeS4Strategy(
            nextBars,
            (ind.strategyPreset as S4Mode) || 'm2',
            ind.allowShort ?? false
          );
          entry.s4.k1.setData(toLineData(s4.k1));
          entry.s4.d1.setData(toLineData(s4.d1));
          entry.s4.d2.setData(toLineData(s4.d2));
          entry.s4.d3.setData(toLineData(s4.d3));
          entry.s4.d4.setData(toLineData(s4.d4));
          allSignals.push(...s4.signals);
          if (s4.status) badges.push(s4.status);
        } else if (ind.type === 'CUSTOM' && ind.formula && entry.line) {
          const res = evaluateCustomFormula(ind.formula, nextBars);
          if (!res.error) entry.line.setData(toLineData(res.values));
        }
      }

      // 4b. Apply strategy entry/exit markers on main chart (must be sorted by time asc)
      allSignals.sort((a, b) => a.time - b.time);
      const markers: SeriesMarker<Time>[] = allSignals.map(sig => ({
        time: sig.time as UTCTimestamp,
        position: sig.kind === 'long' ? 'belowBar' : sig.kind === 'short' ? 'aboveBar' : 'aboveBar',
        shape: sig.kind === 'long' ? 'arrowUp' : sig.kind === 'short' ? 'arrowDown' : 'circle',
        color: sig.color,
        text: sig.label,
      }));
      managed.markers.setMarkers(markers);
      setStrategyBadges(badges);

      // 5. Manage visible range cleanly
      if (resetRange) {
        const total = disp.length;
        if (total > 120) {
          chart.timeScale().setVisibleLogicalRange({ from: total - 120, to: total + 6 });
        } else {
          chart.timeScale().fitContent();
        }
        hasInitialRangeRef.current = true;
      } else if (prevRange && prependShift > 0) {
        chart.timeScale().setVisibleLogicalRange({
          from: prevRange.from + prependShift,
          to: prevRange.to + prependShift,
        });
      }
      setRenderTick(t => t + 1);
    },
    [pane.candleType,eligible,pane.symbol]
  );

  // Load older historical bars when user scrolls/zooms near left edge
  const triggerLoadOlder = useCallback(async () => {
    if (
      Date.now() < retryAfter.current ||
      loadingOlderRef.current ||
      !hasMoreHistoryRef.current ||
      rawBarsRef.current.length === 0 ||
      (sourceRef.current !== 'proxy' && rawBarsRef.current.length >= MAX_HISTORY_BARS)
    ) {
      return;
    }
    const token = generation.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const oldest = rawBarsRef.current[0];
      const older = await fetchOlderMarketBars(
        symbolInfo,
        pane.timeframe,
        oldest,
        sourceRef.current,
        proxyUrl
      );
      if (token !== generation.current) return;
      setHistoryError(false);
      if (!older.length) {
        hasMoreHistoryRef.current = false;
      } else {
        // Deduplicate & prepend
        const existingFirstTime = rawBarsRef.current[0]?.time ?? Infinity;
        const freshOlder = older.filter(b => b.time < existingFirstTime);
        if (freshOlder.length === 0) {
          hasMoreHistoryRef.current = false;
        } else {
          const merged = [...freshOlder, ...rawBarsRef.current];
          rawBarsRef.current = merged;
          pendingPrependShiftRef.current += freshOlder.length;
          setBars(merged);
        }
      }
    } catch {
      if (token === generation.current) {
        retryAfter.current = Date.now() + 10000;
        setHistoryError(true);
      }
    } finally {
      if (token !== generation.current) return;
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [symbolInfo, pane.timeframe, proxyUrl]);

  // 1. Fetch initial historical bars + subscribe Binance WS
  useEffect(() => {
    let cancelled = false;
    let unsubWs: (() => void) | null = null;
    setLoading(true);
    setPendingPoint(null);
    hasInitialRangeRef.current = false;
    hasMoreHistoryRef.current = true;
    loadingOlderRef.current = false;
    pendingPrependShiftRef.current = 0;

    generation.current++;
    retryAfter.current = 0;
    setHistoryError(false);
    setLoadingOlder(false);
    rawBarsRef.current = [];
    setBars([]);
    setHud({bar:null, source:'offline'});
    let timer: number;
    const refresh = async () => {
      const res = await fetchMarketBars(symbolInfo, pane.timeframe, proxyUrl);
      if (cancelled) return;
      setLoading(false);
      if (!res.bars.length) {
        setHud(h => ({...h, source:'offline', note: h.bar ? '갱신 실패 · 마지막 수신 가격 표시 중' : res.note}));
        timer = window.setTimeout(refresh, 15000);
        return;
      }
      const prev = rawBarsRef.current;
      const korean = res.source === 'upbit' || res.source === 'bithumb';
      const next = korean || res.source === 'proxy' ? [...prev.filter(b => b.time < res.bars[0].time), ...res.bars] : res.bars;
      rawBarsRef.current = next;
      sourceRef.current = res.source;
      setBars(next);
      setHud({bar: next[next.length - 1], source: res.source, note: res.note});

      if (res.source === 'binance' && pane.timeframe !== '1Y') {
        unsubWs = subscribeBinanceKline(
          symbolInfo.symbol,
          pane.timeframe,
          liveBar => {
            if (cancelled) return;
            const prev = rawBarsRef.current;
            if (!prev.length) return;
            const last = prev[prev.length - 1];
            let next: BarData[];
            if (liveBar.time === last.time) {
              next = [...prev.slice(0, -1), liveBar];
            } else if (liveBar.time > last.time) {
              next = [...prev, liveBar];
            } else {
              return;
            }
            rawBarsRef.current = next;
            setBars(next);
            setHud(h => ({ ...h, bar: liveBar }));
          }
        );
      } else {
        timer = window.setTimeout(refresh, korean ? 12000 : 30000);
      }
    };
    void refresh();

    return () => {
      cancelled = true;
      generation.current++;
      window.clearTimeout(timer);
      if (unsubWs) unsubWs();
    };
  }, [symbolInfo, pane.timeframe, proxyUrl]);

  // 2. Create lightweight-charts v5 structure ONLY when structural config changes (NOT on bars tick!)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === 'dark';
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0b0e14' : '#ffffff' },
        textColor: isDark ? '#94a3b8' : '#475569',
        panes: {
          separatorColor: isDark ? '#1e293b' : '#cbd5e1',
          separatorHoverColor: '#3b82f6',
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148,163,184,0.07)' : 'rgba(15,23,42,0.06)' },
        horzLines: { color: isDark ? 'rgba(148,163,184,0.07)' : 'rgba(15,23,42,0.06)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: isDark ? '#1e293b' : '#e2e8f0',
      },
      timeScale: {
        borderColor: isDark ? '#1e293b' : '#e2e8f0',
        timeVisible: !['1d', '1w', '1M', '1Y'].includes(pane.timeframe),
        secondsVisible: false,
        minBarSpacing: 0.5,
        rightOffset: 8,
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });

    chartRef.current = chart;

    // --- MAIN PRICE SERIES (Pane 0) with explicit currency priceFormat ---
    const mainPriceFormat = {
      type: 'custom' as const,
      minMove: Math.pow(10, -symbolInfo.decimals),
      formatter: (price: number) => formatPrice(price),
    };

    let mainSeries: ISeriesApi<SeriesType>;
    if (pane.candleType === 'line') {
      mainSeries = chart.addSeries(
        LineSeries,
        { color: '#3b82f6', lineWidth: 2, priceFormat: mainPriceFormat },
        0
      );
    } else if (pane.candleType === 'area') {
      mainSeries = chart.addSeries(
        AreaSeries,
        {
          lineColor: '#3b82f6',
          topColor: 'rgba(59,130,246,0.32)',
          bottomColor: 'rgba(59,130,246,0.02)',
          lineWidth: 2,
          priceFormat: mainPriceFormat,
        },
        0
      );
    } else {
      mainSeries = chart.addSeries(
        CandlestickSeries,
        {
          upColor: '#22c55e',
          downColor: '#ef4444',
          borderVisible: false,
          wickUpColor: '#22c55e',
          wickDownColor: '#ef4444',
          priceFormat: mainPriceFormat,
        },
        0
      );
    }

    const managed: ManagedSeries = {
      main: mainSeries,
      markers: createSeriesMarkers(mainSeries, []),
      overlays: new Map(),
      subPanes: new Map(),
    };

    // --- OVERLAY INDICATORS (Pane 0) ---
    for (const ind of pane.indicators) {
      if (!ind.enabled || !ind.overlay) continue;
      if (ind.type === 'VOL') {
        const volSeries = chart.addSeries(
          HistogramSeries,
          { priceFormat: { type: 'volume' }, priceScaleId: 'volume' },
          0
        );
        chart.priceScale('volume', 0).applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        managed.vol = volSeries;
      } else if (ind.type === 'SMA' || ind.type === 'SMMA' || ind.type === 'EMA' || ind.type === 'VWAP' || ind.type === 'CUSTOM') {
        const s = chart.addSeries(
          LineSeries,
          {
            color: ind.color,
            lineWidth: ind.type === 'VWAP' || ind.type === 'CUSTOM' ? 2 : 1,
            priceLineVisible: false,
            lastValueVisible: ind.type === 'CUSTOM',
          },
          0
        );
        managed.overlays.set(ind.id, { ind, series: [s] });
      } else if (ind.type === 'BB') {
        const sUp = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 0);
        const sMid = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, 0);
        const sLo = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 0);
        managed.overlays.set(ind.id, { ind, series: [sUp, sMid, sLo] });
      } else if (ind.type === 'S1') {
        const sSmma = chart.addSeries(LineSeries, { color: '#38bdf8', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, title: `SMMA(${ind.period ?? 7})` }, 0);
        const sMa = chart.addSeries(LineSeries, { color: '#22c55e', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, title: `MA(${ind.slow ?? 50})` }, 0);
        const sUp = chart.addSeries(LineSeries, { color: 'rgba(245,158,11,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, 0);
        const sLo = chart.addSeries(LineSeries, { color: 'rgba(245,158,11,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, 0);
        managed.overlays.set(ind.id, { ind, series: [sSmma, sMa, sUp, sLo] });
      }
    }

    // --- SUB-PANE INDICATORS (Pane 1, 2, ...) ---
    let nextPane = 1;
    for (const ind of pane.indicators) {
      if (!ind.enabled || ind.overlay) continue;
      const pIdx = nextPane++;
      if (ind.type === 'RSI') {
        const s = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 2, title: ind.name }, pIdx);
        s.createPriceLine({ price: 70, color: 'rgba(239,68,68,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '70' });
        s.createPriceLine({ price: 30, color: 'rgba(34,197,94,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '30' });
        managed.subPanes.set(ind.id, { ind, line: s });
      } else if (ind.type === 'MACD') {
        const hist = chart.addSeries(HistogramSeries, { priceLineVisible: false, title: 'Hist' }, pIdx);
        const macd = chart.addSeries(LineSeries, { color: '#3b82f6', lineWidth: 1, priceLineVisible: false, title: 'MACD' }, pIdx);
        const signal = chart.addSeries(LineSeries, { color: '#f59e0b', lineWidth: 1, priceLineVisible: false, title: 'Signal' }, pIdx);
        managed.subPanes.set(ind.id, { ind, macd: { hist, macd, signal } });
      } else if (ind.type === 'CRS') {
        const candidate = ind.strategyPreset === 'candidate_c';
        const mainLine = chart.addSeries(
          LineSeries,
          { color: ind.color, lineWidth: 2, title: `CRS(${candidate ? 365 : ind.period ?? 365})` },
          pIdx
        );
        const sigLine = chart.addSeries(
          LineSeries,
          { color: '#f59e0b', lineWidth: 1, priceLineVisible: false, title: `EMA(${candidate ? 90 : ind.signal ?? 90})` },
          pIdx
        );
        mainLine.createPriceLine({ price: 50, color: 'rgba(16,185,129,0.65)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '+50' });
        mainLine.createPriceLine({ price: 25, color: 'rgba(16,185,129,0.30)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '+25' });
        mainLine.createPriceLine({ price: 0, color: 'rgba(148,163,184,0.60)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '0' });
        mainLine.createPriceLine({ price: -25, color: 'rgba(239,68,68,0.30)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '-25' });
        mainLine.createPriceLine({ price: -50, color: 'rgba(239,68,68,0.65)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '-50' });
        const background = createCrsBackground(chart.timeScale(), isDark);
        mainSeries.attachPrimitive(background);
        const stop = candidate ? chart.addSeries(LineSeries, {color:'#e69128',lineWidth:2,priceLineVisible:false,lastValueVisible:false},0) : undefined;
        const target = candidate ? chart.addSeries(LineSeries, {color:'#9575cd',lineWidth:1,priceLineVisible:false,lastValueVisible:false},0) : undefined;
        managed.subPanes.set(ind.id, { ind, crs: { stop, target, main: mainLine, signal: sigLine, background } });
      } else if (ind.type === 'S4') {
        const k1 = chart.addSeries(LineSeries, { color: '#2563eb', lineWidth: 1, priceLineVisible: false, title: 'K1(676)' }, pIdx);
        const d1 = chart.addSeries(LineSeries, { color: '#22c55e', lineWidth: 2, priceLineVisible: false, title: 'D1(156)' }, pIdx);
        const d2 = chart.addSeries(LineSeries, { color: '#ef4444', lineWidth: 2, priceLineVisible: false, title: 'D2(38)' }, pIdx);
        const d3 = chart.addSeries(LineSeries, { color: '#d946ef', lineWidth: 2, priceLineVisible: false, title: 'D3(19)' }, pIdx);
        const d4 = chart.addSeries(LineSeries, { color: isDark ? '#f8fafc' : '#0f172a', lineWidth: 2, title: 'D4(500)' }, pIdx);
        d4.createPriceLine({ price: 100, color: 'rgba(239,68,68,0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '100' });
        d4.createPriceLine({ price: 80, color: 'rgba(148,163,184,0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '80' });
        d4.createPriceLine({ price: 20, color: 'rgba(148,163,184,0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '20' });
        d4.createPriceLine({ price: 0, color: 'rgba(239,68,68,0.5)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '0' });
        managed.subPanes.set(ind.id, { ind, s4: { k1, d1, d2, d3, d4 } });
      } else if (ind.type === 'CUSTOM') {
        const s = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 2, title: ind.name }, pIdx);
        managed.subPanes.set(ind.id, { ind, line: s });
      }
    }

    managedRef.current = managed;

    // Set proportional sub-pane heights
    const chartPanes = chart.panes();
    if (chartPanes.length > 1) {
      const subH = Math.max(80, Math.floor(el.clientHeight * 0.2));
      for (let i = 1; i < chartPanes.length; i++) {
        try {
          chartPanes[i].setHeight(subH);
        } catch {
          // ignore
        }
      }
    }

    // Populate immediately if bars already loaded
    if (rawBarsRef.current.length > 0) {
      syncSeriesData(rawBarsRef.current, !hasInitialRangeRef.current, 0);
    }

    // Crosshair move -> update HUD
    chart.subscribeCrosshairMove(param => {
      if (param.time && typeof param.time === 'number') {
        const b = barMapRef.current.get(param.time);
        if (b) setHud(h => ({ ...h, bar: b }));
      } else {
        const disp = displayBarsRef.current;
        setHud(h => ({ ...h, bar: disp[disp.length - 1] ?? null }));
      }
    });

    // Visible range change -> sync SVG drawings + auto-load older candles near left edge
    const onRangeChange = (range: { from: number; to: number } | null) => {
      setRenderTick(t => t + 1);
      if (range && range.from < (s4Stock ? 1200 : 25)) {
        triggerLoadOlder();
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    const ro = new ResizeObserver(() => {
      if (!containerRef.current) return;
      chart.applyOptions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });
      setRenderTick(t => t + 1);
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      chart.remove();
      chartRef.current = null;
      managedRef.current = null;
    };
  }, [s4Stock, proxyUrl, pane.symbol, pane.timeframe, pane.candleType, pane.indicators, theme, formatPrice, symbolInfo.decimals, syncSeriesData, triggerLoadOlder]);

  // 3. In-place data update when bars change (live tick OR historical backfill)
  useEffect(() => {
    if (bars.length === 0) return;
    const shift = pendingPrependShiftRef.current;
    pendingPrependShiftRef.current = 0;
    const shouldInitRange = !hasInitialRangeRef.current;
    syncSeriesData(bars, shouldInitRange, shift);

    if (bars !== rawBarsRef.current) return;
    // Warm up all available stock history so D4 starts as far back as possible.
    const left = chartRef.current?.timeScale().getVisibleLogicalRange()?.from;
    if (s4Stock || (s4Enabled && bars.length < 1300) || (left != null && left < 25)) {
      triggerLoadOlder();
    }
  }, [revision, bars, s4Enabled, s4Stock, pane.indicators, syncSeriesData, triggerLoadOlder]);

  // 4. Drawing overlay pointer handlers
  const coordsToPoint = (e: React.MouseEvent<SVGSVGElement>): DrawingPoint | null => {
    const chart = chartRef.current;
    const series = managedRef.current?.main;
    if (!chart || !series) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const t = chart.timeScale().coordinateToTime(x);
    const p = series.coordinateToPrice(y);
    if (t == null || p == null || typeof t !== 'number') return null;
    return { time: t, price: Number(p) };
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    onSelectPane();
    if (activeTool === 'crosshair') return;
    const pt = coordsToPoint(e);
    if (!pt) return;

    if (activeTool === 'hline') {
      onAddDrawing({
        id: `drw-${Date.now()}`,
        type: 'hline',
        p1: pt,
        color: '#3b82f6',
      });
      onToolFinished();
      return;
    }

    if (!pendingPoint) {
      setPendingPoint(pt);
    } else {
      onAddDrawing({
        id: `drw-${Date.now()}`,
        type: activeTool,
        p1: pendingPoint,
        p2: pt,
        color: '#3b82f6',
      });
      setPendingPoint(null);
      setHoverPoint(null);
      onToolFinished();
    }
  };

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pendingPoint) return;
    const pt = coordsToPoint(e);
    if (pt) setHoverPoint(pt);
  };

  const projectedDrawings = useMemo(() => {
    void renderTick;
    const chart = chartRef.current;
    const series = managedRef.current?.main;
    const el = containerRef.current;
    if (!chart || !series || !el) return [];

    const all: DrawingItem[] = [...pane.drawings];
    if (
      pendingPoint &&
      hoverPoint &&
      (activeTool === 'trendline' || activeTool === 'fib' || activeTool === 'measure')
    ) {
      all.push({
        id: 'pending',
        type: activeTool,
        p1: pendingPoint,
        p2: hoverPoint,
        color: '#60a5fa',
      });
    }

    const width = el.clientWidth;
    const toXY = (pt: DrawingPoint) => {
      const x = chart.timeScale().timeToCoordinate(pt.time as UTCTimestamp);
      const y = series.priceToCoordinate(pt.price);
      return { x, y };
    };

    return all.map(d => {
      const c1 = toXY(d.p1);
      const c2 = d.p2 ? toXY(d.p2) : null;
      return { d, c1, c2, width };
    });
  }, [pane.drawings, pendingPoint, hoverPoint, activeTool, renderTick]);

  const formatDuration = (sec: number) => {
    const abs = Math.abs(sec);
    if (abs < 3600) return `${Math.round(abs / 60)}분`;
    if (abs < 86400) return `${(abs / 3600).toFixed(1)}시간`;
    return `${(abs / 86400).toFixed(1)}일`;
  };

  const activeBar = hud.bar;
  const isUp = activeBar ? activeBar.close >= activeBar.open : true;

  return (
    <div
      onMouseDown={onSelectPane}
      className={`relative w-full h-full flex flex-col overflow-hidden ${
        isMulti
          ? isActive
            ? 'ring-2 ring-inset ring-blue-500'
            : 'ring-1 ring-inset ring-slate-700/60'
          : ''
      }`}
    >
      {/* Chart Canvas Container */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Synchronized SVG Drawing Layer */}
      <svg
        onClick={handleSvgClick}
        onMouseMove={handleSvgMove}
        className={`absolute inset-0 w-full h-full z-10 ${
          activeTool === 'crosshair' ? 'pointer-events-none' : 'pointer-events-auto cursor-crosshair'
        }`}
      >
        {projectedDrawings.map(({ d, c1, c2, width }) => {
          if (d.type === 'hline' && c1.y != null) {
            return (
              <g key={d.id}>
                <line
                  x1={0}
                  y1={c1.y}
                  x2={width - 60}
                  y2={c1.y}
                  stroke={d.color}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                />
                <text x={8} y={c1.y - 5} fill={d.color} fontSize={11} fontFamily="monospace">
                  H-Line {formatPrice(d.p1.price)}
                </text>
              </g>
            );
          }
          if (d.type === 'trendline' && c1.x != null && c1.y != null && c2?.x != null && c2?.y != null) {
            return (
              <g key={d.id}>
                <line x1={c1.x} y1={c1.y} x2={c2.x} y2={c2.y} stroke={d.color} strokeWidth={2} />
                <circle cx={c1.x} cy={c1.y} r={3.5} fill={d.color} />
                <circle cx={c2.x} cy={c2.y} r={3.5} fill={d.color} />
              </g>
            );
          }
          if (d.type === 'measure' && c1.x != null && c1.y != null && c2?.x != null && c2?.y != null && d.p2) {
            const xMin = Math.min(c1.x, c2.x);
            const yMin = Math.min(c1.y, c2.y);
            const boxW = Math.max(Math.abs(c2.x - c1.x), 2);
            const boxH = Math.max(Math.abs(c2.y - c1.y), 2);
            const delta = d.p2.price - d.p1.price;
            const pct = d.p1.price !== 0 ? (delta / d.p1.price) * 100 : 0;
            const up = delta >= 0;
            const strokeCol = up ? '#10b981' : '#ef4444';
            const fillCol = up ? 'rgba(16,185,129,0.18)' : 'rgba(239,68,68,0.18)';
            const deltaSign = up ? '+' : '-';
            const deltaStr = `${deltaSign}${symbolInfo.currency}${Math.abs(delta).toLocaleString('en-US', {
              minimumFractionDigits: symbolInfo.decimals,
              maximumFractionDigits: symbolInfo.decimals,
            })}`;
            const pctStr = `${up ? '+' : ''}${pct.toFixed(2)}%`;

            const tStart = Math.min(d.p1.time, d.p2.time);
            const tEnd = Math.max(d.p1.time, d.p2.time);
            let barCount = 0;
            for (const b of displayBarsRef.current) {
              if (b.time >= tStart && b.time <= tEnd) barCount++;
            }
            const durStr = formatDuration(tEnd - tStart);
            const subLine = `${barCount}봉 · ${durStr}`;

            const labelW = 168;
            const labelH = 42;
            const rawLx = xMin + boxW / 2 - labelW / 2;
            const lx = Math.max(6, Math.min(width - labelW - 72, rawLx));
            const ly = up ? Math.max(6, yMin - labelH - 8) : yMin + boxH + 8;

            const midX = xMin + boxW / 2;
            const midY = yMin + boxH / 2;

            return (
              <g key={d.id}>
                <rect
                  x={xMin}
                  y={yMin}
                  width={boxW}
                  height={boxH}
                  fill={fillCol}
                  stroke={strokeCol}
                  strokeWidth={1.4}
                />
                {/* Center vertical & horizontal guide lines */}
                <line x1={midX} y1={yMin} x2={midX} y2={yMin + boxH} stroke={strokeCol} strokeWidth={1} strokeDasharray="3 3" />
                <line x1={xMin} y1={midY} x2={xMin + boxW} y2={midY} stroke={strokeCol} strokeWidth={1} strokeDasharray="3 3" />
                <circle cx={c1.x} cy={c1.y} r={3.5} fill={strokeCol} />
                <circle cx={c2.x} cy={c2.y} r={3.5} fill={strokeCol} />

                {/* Floating measurement badge */}
                <rect
                  x={lx}
                  y={ly}
                  width={labelW}
                  height={labelH}
                  rx={6}
                  fill={strokeCol}
                  fillOpacity={0.94}
                />
                <text
                  x={lx + labelW / 2}
                  y={ly + 16}
                  fill="#ffffff"
                  fontSize={12}
                  fontWeight="bold"
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {pctStr} ({deltaStr})
                </text>
                <text
                  x={lx + labelW / 2}
                  y={ly + 32}
                  fill="rgba(255,255,255,0.9)"
                  fontSize={10}
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {subLine}
                </text>
              </g>
            );
          }
          if (d.type === 'fib' && c1.x != null && c1.y != null && c2?.x != null && c2?.y != null && d.p2) {
            const xLeft = Math.min(c1.x, c2.x);
            const xRight = Math.max(c1.x, c2.x, xLeft + 100);
            const diff = d.p2.price - d.p1.price;
            const series = managedRef.current?.main;
            return (
              <g key={d.id}>
                {FIB_LEVELS.map(lv => {
                  const pVal = d.p2!.price - diff * lv.ratio;
                  const yPos = series?.priceToCoordinate(pVal);
                  if (yPos == null) return null;
                  return (
                    <g key={lv.ratio}>
                      <line x1={xLeft} y1={yPos} x2={xRight} y2={yPos} stroke={lv.color} strokeWidth={1.2} />
                      <text x={xLeft + 4} y={yPos - 4} fill={lv.color} fontSize={10} fontFamily="monospace">
                        {(lv.ratio * 100).toFixed(1)}% ({formatPrice(pVal)})
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          }
          return null;
        })}
      </svg>

      {/* Active Drawing / Measure Tool Hint Pill */}
      {activeTool !== 'crosshair' && (
        <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-blue-600/90 text-white text-[11px] font-medium shadow-lg whitespace-nowrap">
          {activeTool === 'measure'
            ? pendingPoint
              ? '끝점을 클릭(터치)하면 수익률(%) 구간이 고정됩니다'
              : '수익률 측정: 시작점을 클릭(터치)하세요'
            : activeTool === 'hline'
            ? '수평선을 놓을 가격 위치를 클릭하세요'
            : pendingPoint
            ? '끝점을 클릭하여 완성하세요'
            : '시작점을 클릭하세요'}
        </div>
      )}

      {/* Top-Left OHLCV & Source HUD */}
      <div className="pointer-events-none absolute top-2 left-2.5 z-20 flex flex-col gap-0.5 max-w-[calc(100%-90px)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
          <span className="font-bold text-sm">{symbolInfo.symbol}</span>
          <span
            className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
              symbolInfo.currency === '₩'
                ? 'bg-violet-500/20 text-violet-400'
                : 'bg-sky-500/20 text-sky-400'
            }`}
          >
            {unitLabel}
          </span>
          <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-blue-500/20 text-blue-400">
            {tfLabel}
          </span>
          <span className="px-1.5 py-0.2 rounded text-[10px] bg-slate-500/20 text-slate-400">
            {pane.candleType === 'heikin_ashi' ? 'HA' : pane.candleType.toUpperCase()}
          </span>
          <span
            className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
              hud.source === 'binance'
                ? 'bg-emerald-500/20 text-emerald-400'
                : hud.source === 'proxy'
                ? 'bg-cyan-500/20 text-cyan-400'
                : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            {hud.source === 'binance' ? 'LIVE BINANCE' : hud.source === 'proxy' ? 'YAHOO' : hud.source.toUpperCase()}
          </span>
          <span className="px-1.5 py-0.2 rounded text-[10px] bg-slate-500/15 text-slate-400 font-mono">
            {bars.length.toLocaleString()}봉{loadingOlder ? ' (+로딩중)' : ''}
          </span>
          {activeBar && (
            <span className="flex items-center gap-1.5 font-mono text-[11px]">
              <span className="text-slate-400">O</span>
              <span className={isUp ? 'text-emerald-400' : 'text-red-400'}>{formatPrice(activeBar.open)}</span>
              <span className="text-slate-400">H</span>
              <span className={isUp ? 'text-emerald-400' : 'text-red-400'}>{formatPrice(activeBar.high)}</span>
              <span className="text-slate-400">L</span>
              <span className={isUp ? 'text-emerald-400' : 'text-red-400'}>{formatPrice(activeBar.low)}</span>
              <span className="text-slate-400">C</span>
              <span className={isUp ? 'text-emerald-400' : 'text-red-400'}>{formatPrice(activeBar.close)}</span>
            </span>
          )}
        </div>
        {strategyBadges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            {strategyBadges.map(b => (
              <span
                key={b.tag}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono ${
                  b.pos === 'LONG'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : b.pos === 'SHORT'
                    ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                    : 'bg-slate-500/20 text-slate-400 border border-slate-500/30'
                }`}
              >
                {b.tag}: {b.tag === 'S2 ATR C' && b.pos === 'FLAT' && !['4H 확정봉','재진입 대기'].includes(b.detail) ? b.detail : b.pos + ' (' + b.detail + ')'}
              </span>
            ))}
          </div>
        )}
        {historyError && <div className="text-[10px] text-amber-400">과거 시세 조회 실패 · 다시 시도합니다</div>}
        {s4Stock && bars.length > 0 && bars.length < 1175 && (
          <div className="text-[10px] text-amber-400">
            S4 {bars.length < 676 ? 'K선은 676봉부터' : '일부 선 표시'} · D4까지 {1175 - bars.length}봉 부족
          </div>
        )}
        {hud.note && <div className="text-[10px] text-amber-400/90">{hud.note}</div>}
      </div>

      {/* Loading overlay */}
      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/25 backdrop-blur-[1px]">
          <div className="px-3 py-1.5 rounded bg-slate-900/90 border border-slate-700 text-xs text-slate-200">
            {symbolInfo.symbol} ({tfLabel}) 불러오는 중...
          </div>
        </div>
      )}
    </div>
  );
};
