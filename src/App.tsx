import { marketProxy } from './lib/proxy';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart2,
  Columns2,
  Crosshair,
  Grid2x2,
  List,
  Minus,
  Monitor,
  Moon,
  Rows2,
  Ruler,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  TIMEFRAMES,
  type AppSettings,
  type CandleType,
  type ChartPaneConfig,
  type DrawingItem,
  type DrawingTool,
  type IndicatorConfig,
  type LayoutMode,
  type PersistedWorkspace,
  type ThemeMode,
  type WatchlistQuote,
} from './types/chart';
import { createDefaultWorkspace, loadWorkspace, saveWorkspace } from './lib/storage';
import { fetchWatchlistQuotes, resolveSymbolInfo } from './lib/marketData';
import { ChartPanel } from './components/ChartPanel';
import { WatchlistSidebar } from './components/WatchlistSidebar';
import { IndicatorModal } from './components/IndicatorModal';
import { SettingsModal } from './components/SettingsModal';

type MobileTab = 'chart' | 'watchlist';

const THEME_CYCLE: ThemeMode[] = ['system', 'light', 'dark'];

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function App() {
  const [workspace, setWorkspace] = useState<PersistedWorkspace>(() => loadWorkspace());
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemDark());
  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [quotes, setQuotes] = useState<Record<string, WatchlistQuote>>({});
  const [mobileTab, setMobileTab] = useState<MobileTab>('chart');

  // Track OS / smartphone dark mode changes live
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const themeMode: ThemeMode = workspace.settings.theme || 'system';
  const resolvedTheme: 'dark' | 'light' =
    themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;
  const isDark = resolvedTheme === 'dark';

  // Persist workspace to localStorage and sync <html>/<body> theme
  useEffect(() => {
    saveWorkspace(workspace);
    document.documentElement.classList.toggle('dark', isDark);
    document.body.style.backgroundColor = isDark ? '#0b0e14' : '#ffffff';
    document.body.style.color = isDark ? '#f1f5f9' : '#0f172a';
  }, [workspace, isDark]);

  // Refresh watchlist quotes on mount & every 30s
  const requestId = React.useRef(0);
  const refreshQuotes = useCallback(() => {
    const id = ++requestId.current;
    fetchWatchlistQuotes(workspace.watchlist, marketProxy(workspace.settings.proxyUrl), partial => {
      if (id === requestId.current) setQuotes(prev => ({...prev, ...partial}));
    }).then(data => {
      if (id === requestId.current) setQuotes(data);
    });
  }, [workspace.watchlist, workspace.settings.proxyUrl]);

  useEffect(() => {
    refreshQuotes();
    const timer = setInterval(refreshQuotes, 30000);
    return () => clearInterval(timer);
  }, [refreshQuotes]);

  const visiblePaneCount = workspace.layout === '1' ? 1 : workspace.layout === '4' ? 4 : 2;
  const visiblePanes = workspace.panes.slice(0, visiblePaneCount);

  const activePane = useMemo(
    () => visiblePanes.find(p => p.id === workspace.activePaneId) || visiblePanes[0],
    [visiblePanes, workspace.activePaneId]
  );

  const updateActivePane = useCallback(
    (updater: (pane: ChartPaneConfig) => ChartPaneConfig) => {
      setWorkspace(prev => ({
        ...prev,
        panes: prev.panes.map(p => (p.id === activePane.id ? updater(p) : p)),
      }));
    },
    [activePane.id]
  );

  const updatePaneById = useCallback(
    (paneId: string, updater: (pane: ChartPaneConfig) => ChartPaneConfig) => {
      setWorkspace(prev => ({
        ...prev,
        panes: prev.panes.map(p => (p.id === paneId ? updater(p) : p)),
      }));
    },
    []
  );

  const handleSelectSymbol = (rawSymbol: string) => {
    const info = resolveSymbolInfo(rawSymbol, workspace.watchlist);
    updateActivePane(p => ({ ...p, symbol: info.symbol }));
    // On mobile, selecting a symbol from watchlist automatically returns to the main chart view
    setMobileTab('chart');
  };

  const handleQuickSymbolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!symbolQuery.trim()) return;
    handleSelectSymbol(symbolQuery.trim());
    setSymbolQuery('');
  };

  const handleAddWatchlistSymbol = (raw: string) => {
    const info = resolveSymbolInfo(raw, workspace.watchlist);
    setWorkspace(prev => {
      if (prev.watchlist.some(s => s.symbol.toUpperCase() === info.symbol.toUpperCase())) {
        return prev;
      }
      return { ...prev, watchlist: [info, ...prev.watchlist] };
    });
    handleSelectSymbol(info.symbol);
  };

  const handleRemoveWatchlistSymbol = (symbol: string) => {
    setWorkspace(prev => ({
      ...prev,
      watchlist: prev.watchlist.filter(s => s.symbol !== symbol),
    }));
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setWorkspace(prev => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  };

  const handleCycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(themeMode);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    handleUpdateSettings({ theme: next });
  };

  const handleSetLayout = (layout: LayoutMode) => {
    setWorkspace(prev => ({
      ...prev,
      layout,
      activePaneId: layout === '1' ? prev.panes[0].id : prev.activePaneId,
    }));
  };

  const handleIndicatorsChange = (next: IndicatorConfig[]) => {
    updateActivePane(p => ({ ...p, indicators: next }));
  };

  const handleAddDrawing = (paneId: string, drawing: DrawingItem) => {
    updatePaneById(paneId, p => ({ ...p, drawings: [...p.drawings, drawing] }));
  };

  const handleClearDrawings = () => {
    updateActivePane(p => ({ ...p, drawings: [] }));
  };

  const gridClass =
    workspace.layout === '1'
      ? 'grid-cols-1 grid-rows-1'
      : workspace.layout === '2h'
      ? 'grid-cols-1 md:grid-cols-2 grid-rows-2 md:grid-rows-1'
      : workspace.layout === '2v'
      ? 'grid-cols-1 grid-rows-2'
      : 'grid-cols-1 md:grid-cols-2 grid-rows-4 md:grid-rows-2';

  const enabledIndCount = activePane.indicators.filter(i => i.enabled).length;
  const themeLabel = themeMode === 'system' ? '자동' : themeMode === 'light' ? '화이트' : '다크';

  return (
    <div
      className={`h-[100dvh] w-screen flex flex-col overflow-hidden text-xs ${
        isDark ? 'bg-[#0b0e14] text-slate-100' : 'bg-white text-slate-900'
      }`}
    >
      {/* TOP HEADER */}
      <header
        className={`flex flex-col border-b shrink-0 z-20 ${
          isDark ? 'bg-[#111622] border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        {/* Row 1: Brand Title + Quick Actions (always clean on both PC & mobile) */}
        <div
          className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b ${
            isDark ? 'border-slate-800/80' : 'border-slate-200/80'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-sm tracking-tight truncate">
              zzolbo의 Market Monitoring
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Multi-Chart Layout (Desktop only) */}
            <div
              className={`hidden md:flex items-center gap-0.5 p-0.5 rounded border ${
                isDark ? 'border-slate-800 bg-[#0b0e14]' : 'border-slate-200 bg-white'
              }`}
            >
              {[
                { id: '1' as LayoutMode, icon: Square, title: '1분할' },
                { id: '2h' as LayoutMode, icon: Columns2, title: '2분할 (좌우)' },
                { id: '2v' as LayoutMode, icon: Rows2, title: '2분할 (상하)' },
                { id: '4' as LayoutMode, icon: Grid2x2, title: '4분할' },
              ].map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSetLayout(item.id)}
                    title={item.title}
                    className={`p-1 rounded transition ${
                      workspace.layout === item.id
                        ? 'bg-blue-600 text-white'
                        : isDark
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            {/* 3-Mode Theme Toggle (System / Light / Dark) — works on both PC & Smartphone */}
            <button
              onClick={handleCycleTheme}
              title={`화면 테마 전환 (현재: ${themeLabel} · 클릭하여 자동/화이트/다크 전환)`}
              className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition ${
                isDark
                  ? 'border-slate-700 bg-[#0b0e14] text-slate-200 hover:border-blue-500'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500'
              }`}
            >
              {themeMode === 'system' ? (
                <Monitor className="w-3.5 h-3.5 text-blue-500" />
              ) : themeMode === 'light' ? (
                <Sun className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-indigo-400" />
              )}
              <span>{themeLabel}</span>
            </button>

            {/* Settings (Desktop) */}
            <button
              onClick={() => setSettingsModalOpen(true)}
              title="테마·프록시 설정 및 백업"
              className={`hidden md:flex p-1.5 rounded border border-transparent transition ${
                isDark
                  ? 'hover:border-slate-600 text-slate-400 hover:text-slate-100'
                  : 'hover:border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Watchlist Sidebar Toggle (Desktop only; mobile uses bottom tab bar) */}
            <button
              onClick={() => handleUpdateSettings({ showWatchlist: !workspace.settings.showWatchlist })}
              title="관심종목 사이드바"
              className={`hidden md:flex p-1.5 rounded border transition ${
                workspace.settings.showWatchlist
                  ? 'border-blue-500 text-blue-500 bg-blue-500/10'
                  : isDark
                  ? 'border-transparent text-slate-400 hover:border-slate-600'
                  : 'border-transparent text-slate-600 hover:border-slate-300'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Chart Controls (Symbol Search, Timeframes, Candle Type, Indicators) */}
        <div
          className={`${
            mobileTab === 'watchlist' ? 'hidden md:flex' : 'flex'
          } items-center gap-1.5 px-2.5 py-1.5 min-w-0 overflow-x-auto no-scrollbar`}
        >
          {/* Quick Symbol Search Input */}
          <form onSubmit={handleQuickSymbolSubmit} className="relative flex items-center shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
            <input
              type="text"
              value={symbolQuery}
              onChange={e => setSymbolQuery(e.target.value)}
              placeholder={activePane.symbol}
              title="종목 코드 입력 후 Enter (예: BTCUSDT, AAPL, 005930.KS)"
              className={`w-28 sm:w-36 pl-7 pr-2 py-1 rounded border text-xs font-bold uppercase focus:outline-none focus:border-blue-500 ${
                isDark
                  ? 'bg-[#0b0e14] border-slate-700 text-slate-100 placeholder-slate-200'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-700'
              }`}
            />
          </form>

          {/* 11 Timeframes */}
          <div
            className={`flex items-center gap-0.5 px-1.5 border-r shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            {TIMEFRAMES.map(tf => {
              const active = activePane.timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  onClick={() => updateActivePane(p => ({ ...p, timeframe: tf.id }))}
                  className={`px-1.5 py-1 rounded text-xs transition shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white font-semibold'
                      : isDark
                      ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          {/* Candle Type */}
          <select
            value={activePane.candleType}
            onChange={e => updateActivePane(p => ({ ...p, candleType: e.target.value as CandleType }))}
            title="캔들 타입"
            className={`px-2 py-1 rounded border text-xs cursor-pointer shrink-0 ${
              isDark ? 'bg-[#0b0e14] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <option value="candlestick">일반 캔들 (OHLC)</option>
            <option value="heikin_ashi">하이킨 아시 (HA)</option>
            <option value="line">라인 (Line)</option>
            <option value="area">영역 (Area)</option>
          </select>

          {/* Indicators Modal Trigger */}
          <button
            onClick={() => setIndicatorModalOpen(true)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded border transition shrink-0 font-medium ${
              isDark
                ? 'bg-[#0b0e14] border-slate-700 hover:border-blue-500'
                : 'bg-white border-slate-300 hover:border-blue-500'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-blue-500" />
            <span>지표</span>
            <span className="px-1.5 rounded-full text-[10px] bg-blue-500/20 text-blue-500">
              {enabledIndCount}
            </span>
          </button>

          {/* Price / % Range Measure Tool (Accessible on both PC & Smartphone) */}
          <button
            onClick={() => setActiveTool(t => (t === 'measure' ? 'crosshair' : 'measure'))}
            title="구간 수익률(%) 측정 — 시작점과 끝점을 클릭하세요"
            className={`flex items-center gap-1 px-2.5 py-1 rounded border transition shrink-0 font-medium ${
              activeTool === 'measure'
                ? 'bg-blue-600 border-blue-500 text-white'
                : isDark
                ? 'bg-[#0b0e14] border-slate-700 hover:border-blue-500'
                : 'bg-white border-slate-300 hover:border-blue-500'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>측정</span>
          </button>

          {activePane.drawings.length > 0 && (
            <button
              onClick={handleClearDrawings}
              title="측정/드로잉 지우기"
              className="flex items-center gap-1 px-2 py-1 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10 transition shrink-0 text-[11px]"
            >
              <Trash2 className="w-3 h-3" />
              <span>지우기</span>
            </button>
          )}
        </div>
      </header>

      {/* BODY: LEFT DRAWING BAR (Desktop) + CENTER MULTI-CHART + RIGHT WATCHLIST (Desktop) / TABBED VIEW (Mobile) */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden relative">
        {/* Left Drawing Toolbar (visible on Desktop and Mobile chart tab) */}
        <aside
          className={`${
            mobileTab === 'watchlist' ? 'hidden md:flex' : 'flex'
          } w-9 md:w-10 shrink-0 border-r flex-col items-center py-2 gap-1.5 z-10 ${
            isDark ? 'bg-[#111622] border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {[
            { id: 'crosshair' as DrawingTool, icon: Crosshair, title: '십자선 / 이동' },
            { id: 'measure' as DrawingTool, icon: Ruler, title: '구간 수익률(%) 측정 (2점 클릭)' },
            { id: 'trendline' as DrawingTool, icon: TrendingUp, title: '추세선 (2점 클릭)' },
            { id: 'hline' as DrawingTool, icon: Minus, title: '수평선 (1점 클릭)' },
            { id: 'fib' as DrawingTool, icon: SlidersHorizontal, title: '피보나치 되돌림 (2점 클릭)' },
          ].map(t => {
            const Icon = t.icon;
            const on = activeTool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTool(t.id)}
                title={t.title}
                className={`w-7 h-7 rounded flex items-center justify-center transition ${
                  on
                    ? 'bg-blue-600 text-white'
                    : isDark
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                    : 'text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
          <div className={`w-6 border-t my-1 ${isDark ? 'border-slate-800' : 'border-slate-200'}`} />
          <button
            onClick={handleClearDrawings}
            title="활성 차트 드로잉 전체 삭제"
            className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </aside>

        {/* Multi-Chart Grid (Always shown on Desktop; shown on Mobile when mobileTab === 'chart') */}
        <main
          className={`${
            mobileTab === 'watchlist' ? 'hidden md:grid' : 'grid'
          } flex-1 min-w-0 min-h-0 gap-0.5 ${gridClass} ${isDark ? 'bg-slate-900' : 'bg-slate-200'}`}
        >
          {visiblePanes.map(pane => (
            <ChartPanel
              key={pane.id}
              pane={pane}
              isActive={pane.id === activePane.id}
              isMulti={visiblePaneCount > 1}
              theme={resolvedTheme}
              proxyUrl={marketProxy(workspace.settings.proxyUrl)}
              watchlist={workspace.watchlist}
              activeTool={pane.id === activePane.id ? activeTool : 'crosshair'}
              onSelectPane={() => setWorkspace(prev => ({ ...prev, activePaneId: pane.id }))}
              onAddDrawing={d => handleAddDrawing(pane.id, d)}
              onToolFinished={() => setActiveTool('crosshair')}
            />
          ))}
        </main>

        {/* Desktop Right Watchlist Sidebar (md+ only) */}
        {workspace.settings.showWatchlist && (
          <div className="hidden md:flex h-full shrink-0">
            <WatchlistSidebar
              watchlist={workspace.watchlist}
              quotes={quotes}
              activeSymbol={activePane.symbol}
              theme={resolvedTheme}
              onSelectSymbol={handleSelectSymbol}
              onAddSymbol={handleAddWatchlistSymbol}
              onRemoveSymbol={handleRemoveWatchlistSymbol}
              onRefreshQuotes={refreshQuotes}
            />
          </div>
        )}

        {/* Mobile Full-Screen Watchlist View (< md only, when mobileTab === 'watchlist') */}
        {mobileTab === 'watchlist' && (
          <div className="flex md:hidden flex-1 min-w-0 min-h-0 h-full">
            <WatchlistSidebar
              watchlist={workspace.watchlist}
              quotes={quotes}
              activeSymbol={activePane.symbol}
              theme={resolvedTheme}
              fullWidth
              onSelectSymbol={handleSelectSymbol}
              onAddSymbol={handleAddWatchlistSymbol}
              onRemoveSymbol={handleRemoveWatchlistSymbol}
              onRefreshQuotes={refreshQuotes}
            />
          </div>
        )}
      </div>

      {/* MOBILE BOTTOM TAB BAR (< md only) */}
      <nav
        className={`flex md:hidden items-center justify-around border-t shrink-0 z-20 px-1 py-1.5 ${
          isDark ? 'bg-[#111622] border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
        style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
      >
        <button
          onClick={() => setMobileTab('chart')}
          className={`flex-1 flex flex-col items-center gap-0.5 py-1 rounded-md transition ${
            mobileTab === 'chart'
              ? 'text-blue-500 font-semibold'
              : isDark
              ? 'text-slate-400'
              : 'text-slate-500'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          <span className="text-[11px]">차트</span>
        </button>

        <button
          onClick={() => setMobileTab('watchlist')}
          className={`flex-1 flex flex-col items-center gap-0.5 py-1 rounded-md transition ${
            mobileTab === 'watchlist'
              ? 'text-blue-500 font-semibold'
              : isDark
              ? 'text-slate-400'
              : 'text-slate-500'
          }`}
        >
          <List className="w-4 h-4" />
          <span className="text-[11px]">관심목록</span>
        </button>

        <button
          onClick={() => setIndicatorModalOpen(true)}
          className={`flex-1 flex flex-col items-center gap-0.5 py-1 rounded-md transition ${
            isDark ? 'text-slate-400 active:text-blue-400' : 'text-slate-500 active:text-blue-600'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span className="text-[11px]">지표 ({enabledIndCount})</span>
        </button>

        <button
          onClick={() => setSettingsModalOpen(true)}
          className={`flex-1 flex flex-col items-center gap-0.5 py-1 rounded-md transition ${
            isDark ? 'text-slate-400 active:text-blue-400' : 'text-slate-500 active:text-blue-600'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span className="text-[11px]">설정</span>
        </button>
      </nav>

      {/* MODALS */}
      <IndicatorModal
        open={indicatorModalOpen}
        theme={resolvedTheme}
        indicators={activePane.indicators}
        onClose={() => setIndicatorModalOpen(false)}
        onChange={handleIndicatorsChange}
      />

      <SettingsModal
        open={settingsModalOpen}
        workspace={workspace}
        resolvedTheme={resolvedTheme}
        onClose={() => setSettingsModalOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onImportWorkspace={ws => setWorkspace(ws)}
        onResetWorkspace={() => setWorkspace(createDefaultWorkspace())}
      />
    </div>
  );
}
