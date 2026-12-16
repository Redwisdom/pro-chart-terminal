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
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  TIMEFRAMES,
  type BarData,
  type ChartPaneConfig,
  type DrawingItem,
  type DrawingPoint,
  type DrawingTool,
  type SymbolInfo,
} from '../types/chart';
import {
  calcBB,
  calcEMA,
  calcMACD,
  calcRSI,
  calcSMA,
  calcVWAP,
  computeHeikinAshi,
  evaluateCustomFormula,
} from '../lib/indicators';
import { fetchMarketBars, resolveSymbolInfo, subscribeBinanceKline } from '../lib/marketData';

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
  source: 'binance' | 'proxy' | 'sim';
  note?: string;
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
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const rawBarsRef = useRef<BarData[]>([]);

  const [bars, setBars] = useState<BarData[]>([]);
  const [loading, setLoading] = useState(true);
  const [hud, setHud] = useState<HudState>({ bar: null, source: 'sim' });
  const [pendingPoint, setPendingPoint] = useState<DrawingPoint | null>(null);
  const [hoverPoint, setHoverPoint] = useState<DrawingPoint | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  const symbolInfo = useMemo(
    () => resolveSymbolInfo(pane.symbol, watchlist),
    [pane.symbol, watchlist]
  );

  const tfLabel = useMemo(
    () => TIMEFRAMES.find(t => t.id === pane.timeframe)?.label ?? pane.timeframe,
    [pane.timeframe]
  );

  const displayBars = useMemo(
    () => (pane.candleType === 'heikin_ashi' ? computeHeikinAshi(bars) : bars),
    [bars, pane.candleType]
  );

  const formatPrice = useCallback(
    (v: number) =>
      v.toLocaleString('en-US', {
        minimumFractionDigits: symbolInfo.decimals,
        maximumFractionDigits: symbolInfo.decimals,
      }),
    [symbolInfo.decimals]
  );

  // 1. Fetch historical bars + subscribe Binance WS if live crypto
  useEffect(() => {
    let cancelled = false;
    let unsubWs: (() => void) | null = null;
    setLoading(true);
    setPendingPoint(null);

    fetchMarketBars(symbolInfo, pane.timeframe, proxyUrl).then(res => {
      if (cancelled) return;
      rawBarsRef.current = res.bars;
      setBars(res.bars);
      setHud({ bar: res.bars[res.bars.length - 1] ?? null, source: res.source, note: res.note });
      setLoading(false);

      if (res.source === 'binance' && pane.timeframe !== '1Y') {
        unsubWs = subscribeBinanceKline(symbolInfo.symbol, pane.timeframe, liveBar => {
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
        });
      }
    });

    return () => {
      cancelled = true;
      if (unsubWs) unsubWs();
    };
  }, [symbolInfo, pane.timeframe, proxyUrl]);

  // 2. Build / rebuild lightweight-charts v5 instance whenever data, candleType, indicators, or theme change
  useEffect(() => {
    const el = containerRef.current;
    if (!el || displayBars.length === 0) return;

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
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });

    chartRef.current = chart;

    // --- MAIN PRICE SERIES (Pane 0) ---
    let mainSeries: ISeriesApi<SeriesType>;
    if (pane.candleType === 'line') {
      const s = chart.addSeries(LineSeries, {
        color: '#3b82f6',
        lineWidth: 2,
      }, 0);
      s.setData(displayBars.map(b => ({ time: b.time as UTCTimestamp, value: b.close })));
      mainSeries = s;
    } else if (pane.candleType === 'area') {
      const s = chart.addSeries(AreaSeries, {
        lineColor: '#3b82f6',
        topColor: 'rgba(59,130,246,0.32)',
        bottomColor: 'rgba(59,130,246,0.02)',
        lineWidth: 2,
      }, 0);
      s.setData(displayBars.map(b => ({ time: b.time as UTCTimestamp, value: b.close })));
      mainSeries = s;
    } else {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: '#22c55e',
        downColor: '#ef4444',
        borderVisible: false,
        wickUpColor: '#22c55e',
        wickDownColor: '#ef4444',
      }, 0);
      s.setData(
        displayBars.map(b => ({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
      mainSeries = s;
    }
    mainSeriesRef.current = mainSeries;

    const closes = bars.map(b => b.close);
    const toLineData = (arr: (number | null)[]) =>
      arr
        .map((v, i) => (v != null && isFinite(v) ? { time: bars[i].time as UTCTimestamp, value: v } : null))
        .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);

    // --- OVERLAY INDICATORS (Pane 0) ---
    for (const ind of pane.indicators) {
      if (!ind.enabled || !ind.overlay) continue;
      if (ind.type === 'VOL') {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: 'volume',
        }, 0);
        chart.priceScale('volume', 0).applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        volSeries.setData(
          displayBars.map(b => ({
            time: b.time as UTCTimestamp,
            value: b.volume,
            color: b.close >= b.open ? 'rgba(34,197,94,0.30)' : 'rgba(239,68,68,0.30)',
          }))
        );
      } else if (ind.type === 'SMA') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        }, 0);
        s.setData(toLineData(calcSMA(closes, ind.period ?? 20)));
      } else if (ind.type === 'EMA') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        }, 0);
        s.setData(toLineData(calcEMA(closes, ind.period ?? 12)));
      } else if (ind.type === 'VWAP') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        }, 0);
        s.setData(toLineData(calcVWAP(bars)));
      } else if (ind.type === 'BB') {
        const bb = calcBB(closes, ind.period ?? 20, ind.mult ?? 2);
        const sUp = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 0);
        const sMid = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false }, 0);
        const sLo = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, 0);
        sUp.setData(toLineData(bb.upper));
        sMid.setData(toLineData(bb.mid));
        sLo.setData(toLineData(bb.lower));
      } else if (ind.type === 'CUSTOM' && ind.formula) {
        const res = evaluateCustomFormula(ind.formula, bars);
        if (!res.error) {
          const s = chart.addSeries(LineSeries, {
            color: ind.color,
            lineWidth: 2,
            priceLineVisible: false,
          }, 0);
          s.setData(toLineData(res.values));
        }
      }
    }

    // --- SUB-PANE INDICATORS (Pane 1, 2, ...) ---
    let nextPane = 1;
    for (const ind of pane.indicators) {
      if (!ind.enabled || ind.overlay) continue;
      const pIdx = nextPane++;
      if (ind.type === 'RSI') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          title: ind.name,
        }, pIdx);
        s.setData(toLineData(calcRSI(closes, ind.period ?? 14)));
        s.createPriceLine({ price: 70, color: 'rgba(239,68,68,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '70' });
        s.createPriceLine({ price: 30, color: 'rgba(34,197,94,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '30' });
      } else if (ind.type === 'MACD') {
        const m = calcMACD(closes, ind.fast ?? 12, ind.slow ?? 26, ind.signal ?? 9);
        const histS = chart.addSeries(HistogramSeries, { priceLineVisible: false, title: 'Hist' }, pIdx);
        histS.setData(
          m.hist
            .map((v, i) =>
              v != null
                ? {
                    time: bars[i].time as UTCTimestamp,
                    value: v,
                    color: v >= 0 ? 'rgba(34,197,94,0.55)' : 'rgba(239,68,68,0.55)',
                  }
                : null
            )
            .filter((x): x is { time: UTCTimestamp; value: number; color: string } => x !== null)
        );
        const macdS = chart.addSeries(LineSeries, { color: '#3b82f6', lineWidth: 1, priceLineVisible: false, title: 'MACD' }, pIdx);
        macdS.setData(toLineData(m.macd));
        const sigS = chart.addSeries(LineSeries, { color: '#f59e0b', lineWidth: 1, priceLineVisible: false, title: 'Signal' }, pIdx);
        sigS.setData(toLineData(m.signal));
      } else if (ind.type === 'CUSTOM' && ind.formula) {
        const res = evaluateCustomFormula(ind.formula, bars);
        if (!res.error) {
          const s = chart.addSeries(LineSeries, {
            color: ind.color,
            lineWidth: 2,
            title: ind.name,
          }, pIdx);
          s.setData(toLineData(res.values));
        }
      }
    }

    // Set proportional sub-pane heights if panes exist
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

    // Fit recent 100 bars
    const total = displayBars.length;
    if (total > 100) {
      chart.timeScale().setVisibleLogicalRange({ from: total - 100, to: total + 5 });
    } else {
      chart.timeScale().fitContent();
    }

    // Crosshair move -> update HUD
    const barMap = new Map<number, BarData>(displayBars.map(b => [b.time, b]));
    chart.subscribeCrosshairMove(param => {
      if (param.time && typeof param.time === 'number') {
        const b = barMap.get(param.time);
        if (b) setHud(h => ({ ...h, bar: b }));
      } else {
        setHud(h => ({ ...h, bar: displayBars[displayBars.length - 1] ?? null }));
      }
    });

    // Re-sync SVG drawing overlay on zoom/pan
    const onRangeChange = () => setRenderTick(t => t + 1);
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

    setRenderTick(t => t + 1);

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
    };
  }, [displayBars, bars, pane.candleType, pane.indicators, pane.timeframe, theme]);

  // 3. Drawing overlay pointer handlers (only active when activeTool !== 'crosshair')
  const coordsToPoint = (e: React.MouseEvent<SVGSVGElement>): DrawingPoint | null => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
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

  // Project drawings to SVG pixel coords
  const projectedDrawings = useMemo(() => {
    void renderTick;
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    const el = containerRef.current;
    if (!chart || !series || !el) return [];

    const all: DrawingItem[] = [...pane.drawings];
    if (pendingPoint && hoverPoint && (activeTool === 'trendline' || activeTool === 'fib')) {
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
          if (d.type === 'fib' && c1.x != null && c1.y != null && c2?.x != null && c2?.y != null && d.p2) {
            const xLeft = Math.min(c1.x, c2.x);
            const xRight = Math.max(c1.x, c2.x, xLeft + 100);
            const diff = d.p2.price - d.p1.price;
            const series = mainSeriesRef.current;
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

      {/* Top-Left OHLCV & Source HUD */}
      <div className="pointer-events-none absolute top-2 left-2.5 z-20 flex flex-col gap-0.5 max-w-[calc(100%-90px)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
          <span className="font-bold text-sm">
            {symbolInfo.symbol}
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
            {hud.source === 'binance' ? 'LIVE BINANCE' : hud.source === 'proxy' ? 'LIVE YAHOO' : 'SIM'}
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
        {hud.note && (
          <div className="text-[10px] text-amber-400/90">{hud.note}</div>
        )}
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
