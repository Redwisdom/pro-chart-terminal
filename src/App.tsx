import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Columns2,
  Crosshair,
  Grid2x2,
  List,
  Minus,
  Moon,
  Rows2,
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
  type WatchlistQuote,
} from './types/chart';
import { createDefaultWorkspace, loadWorkspace, saveWorkspace } from './lib/storage';
import { fetchWatchlistQuotes, resolveSymbolInfo } from './lib/marketData';
import { ChartPanel } from './components/ChartPanel';
import { WatchlistSidebar } from './components/WatchlistSidebar';
import { IndicatorModal } from './components/IndicatorModal';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const [workspace, setWorkspace] = useState<PersistedWorkspace>(() => loadWorkspace());
  const [activeTool, setActiveTool] = useState<DrawingTool>('crosshair');
  const [indicatorModalOpen, setIndicatorModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [quotes, setQuotes] = useState<Record<string, WatchlistQuote>>({});

  const isDark = workspace.settings.theme === 'dark';

  // Persist workspace to localStorage
  useEffect(() => {
    saveWorkspace(workspace);
    document.documentElement.classList.toggle('dark', isDark);
  }, [workspace, isDark]);

  // Refresh watchlist quotes on mount & every 30s
  const refreshQuotes = useCallback(() => {
    fetchWatchlistQuotes(workspace.watchlist, workspace.settings.proxyUrl).then(setQuotes);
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

  const updateActivePane = useCallback((updater: (pane: ChartPaneConfig) => ChartPaneConfig) => {
    setWorkspace(prev => ({
      ...prev,
      panes: prev.panes.map(p => (p.id === activePane.id ? updater(p) : p)),
    }));
  }, [activePane.id]);

  const updatePaneById = useCallback((paneId: string, updater: (pane: ChartPaneConfig) => ChartPaneConfig) => {
    setWorkspace(prev => ({
      ...prev,
      panes: prev.panes.map(p => (p.id === paneId ? updater(p) : p)),
    }));
  }, []);

  const handleSelectSymbol = (rawSymbol: string) => {
    const info = resolveSymbolInfo(rawSymbol, workspace.watchlist);
    updateActivePane(p => ({ ...p, symbol: info.symbol }));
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

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden text-xs ${
        isDark ? 'bg-[#0b0e14] text-slate-100' : 'bg-white text-slate-900'
      }`}
    >
      {/* TOP TOOLBAR */}
      <header
        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 border-b shrink-0 z-20 ${
          isDark ? 'bg-[#111622] border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
          {/* Quick Symbol Search Input */}
          <form onSubmit={handleQuickSymbolSubmit} className="relative flex items-center shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
            <input
              type="text"
              value={symbolQuery}
              onChange={e => setSymbolQuery(e.target.value)}
              placeholder={activePane.symbol}
              title="종목 코드 입력 후 Enter (예: BTCUSDT, AAPL, 005930.KS)"
              className={`w-32 sm:w-36 pl-7 pr-2 py-1 rounded border text-xs font-bold uppercase focus:outline-none focus:border-blue-500 ${
                isDark
                  ? 'bg-[#0b0e14] border-slate-700 text-slate-100 placeholder-slate-200'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-700'
              }`}
            />
          </form>

          {/* 11 Timeframes */}
          <div className={`flex items-center gap-0.5 px-1.5 border-r shrink-0 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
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
            <Activity className="w-3.5 h-3.5 text-blue-400" />
            <span>지표</span>
            <span className="px-1.5 rounded-full text-[10px] bg-blue-500/20 text-blue-400">
              {enabledIndCount}
            </span>
          </button>
        </div>

        {/* Right Controls: Multi-Chart Layout, Theme, Settings, Watchlist */}
        <div className="flex items-center gap-1 shrink-0">
          <div className={`hidden sm:flex items-center gap-0.5 p-0.5 rounded border ${isDark ? 'border-slate-800 bg-[#0b0e14]' : 'border-slate-200 bg-white'}`}>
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
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <button
            onClick={() => handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
            title="테마 전환"
            className="p-1.5 rounded border border-transparent hover:border-slate-600 text-slate-400 hover:text-slate-100"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setSettingsModalOpen(true)}
            title="프록시 설정 및 백업"
            className="p-1.5 rounded border border-transparent hover:border-slate-600 text-slate-400 hover:text-slate-100"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleUpdateSettings({ showWatchlist: !workspace.settings.showWatchlist })}
            title="관심종목 사이드바"
            className={`p-1.5 rounded border transition ${
              workspace.settings.showWatchlist
                ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                : 'border-transparent text-slate-400 hover:border-slate-600'
            }`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* BODY: LEFT DRAWING BAR + CENTER MULTI-CHART + RIGHT WATCHLIST */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        {/* Left Drawing Toolbar */}
        <aside
          className={`w-10 shrink-0 border-r flex flex-col items-center py-2 gap-1.5 z-10 ${
            isDark ? 'bg-[#111622] border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {[
            { id: 'crosshair' as DrawingTool, icon: Crosshair, title: '십자선 / 이동' },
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
            className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </aside>

        {/* Multi-Chart Grid */}
        <main className={`flex-1 min-w-0 min-h-0 grid gap-0.5 ${gridClass} ${isDark ? 'bg-slate-900' : 'bg-slate-200'}`}>
          {visiblePanes.map(pane => (
            <ChartPanel
              key={pane.id}
              pane={pane}
              isActive={pane.id === activePane.id}
              isMulti={visiblePaneCount > 1}
              theme={workspace.settings.theme}
              proxyUrl={workspace.settings.proxyUrl}
              watchlist={workspace.watchlist}
              activeTool={pane.id === activePane.id ? activeTool : 'crosshair'}
              onSelectPane={() => setWorkspace(prev => ({ ...prev, activePaneId: pane.id }))}
              onAddDrawing={d => handleAddDrawing(pane.id, d)}
              onToolFinished={() => setActiveTool('crosshair')}
            />
          ))}
        </main>

        {/* Right Watchlist Sidebar */}
        {workspace.settings.showWatchlist && (
          <WatchlistSidebar
            watchlist={workspace.watchlist}
            quotes={quotes}
            activeSymbol={activePane.symbol}
            theme={workspace.settings.theme}
            onSelectSymbol={handleSelectSymbol}
            onAddSymbol={handleAddWatchlistSymbol}
            onRemoveSymbol={handleRemoveWatchlistSymbol}
            onRefreshQuotes={refreshQuotes}
          />
        )}
      </div>

      {/* MODALS */}
      <IndicatorModal
        open={indicatorModalOpen}
        theme={workspace.settings.theme}
        indicators={activePane.indicators}
        onClose={() => setIndicatorModalOpen(false)}
        onChange={handleIndicatorsChange}
      />

      <SettingsModal
        open={settingsModalOpen}
        workspace={workspace}
        onClose={() => setSettingsModalOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onImportWorkspace={ws => setWorkspace(ws)}
        onResetWorkspace={() => setWorkspace(createDefaultWorkspace())}
      />
    </div>
  );
}
