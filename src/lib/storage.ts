import {
  DEFAULT_INDICATORS,
  DEFAULT_SYMBOLS,
  type ChartPaneConfig,
  type PersistedWorkspace,
} from '../types/chart';

const STORAGE_KEY = 'pro_chart_terminal_workspace_v1';

export function createDefaultPane(id: string, symbol: string, timeframe: ChartPaneConfig['timeframe'] = '1h'): ChartPaneConfig {
  return {
    id,
    symbol,
    timeframe,
    candleType: 'candlestick',
    indicators: DEFAULT_INDICATORS.map(i => ({ ...i })),
    drawings: [],
  };
}

export function createDefaultWorkspace(): PersistedWorkspace {
  return {
    version: 1,
    layout: '1',
    activePaneId: 'pane-1',
    panes: [
      createDefaultPane('pane-1', 'BTCUSDT', '1h'),
      createDefaultPane('pane-2', 'NVDA', '1d'),
      createDefaultPane('pane-3', '005930.KS', '1d'),
      createDefaultPane('pane-4', 'ETHUSDT', '15m'),
    ],
    watchlist: DEFAULT_SYMBOLS.map(s => ({ ...s })),
    settings: {
      proxyUrl: '',
      theme: 'system',
      syncCrosshair: true,
      showWatchlist: true,
    },
  };
}

export function loadWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultWorkspace();
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    const def = createDefaultWorkspace();
    const loadedPanes = Array.isArray(parsed.panes) && parsed.panes.length >= 4 ? parsed.panes : def.panes;
    const ensureTypes: Array<'S1' | 'CRS' | 'S4'> = ['S1', 'CRS', 'S4'];
    const migratedPanes = loadedPanes.map(p => {
      let inds = [...p.indicators];
      for (const t of ensureTypes) {
        if (!inds.some(i => i.type === t)) {
          const defInd = DEFAULT_INDICATORS.find(i => i.type === t);
          if (defInd) inds = [...inds, { ...defInd }];
        }
      }
      // Ensure existing CRS has default strategyPreset
      inds = inds.map(i =>
        i.type === 'CRS' && !i.strategyPreset
          ? { ...i, strategyPreset: 's2_only', allowShort: false }
          : i
      );
      return { ...p, indicators: inds };
    });
    const rawWatchlist = Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0 ? parsed.watchlist : def.watchlist;
    const healedWatchlist = rawWatchlist.map(item => {
      const upper = item.symbol.toUpperCase();
      if ((upper.endsWith('KRW') || upper.startsWith('KRW-')) && upper !== 'USDKRW' && item.currency !== '₩') {
        const base = upper.startsWith('KRW-') ? upper.slice(4) : upper.slice(0, -3);
        return {
          ...item,
          symbol: `${base}KRW`,
          name: `${base} (원화)`,
          market: 'CRYPTO' as const,
          basePrice: base === 'BTC' ? 140000000 : base === 'ETH' ? 4950000 : 150000,
          decimals: 0,
          currency: '₩',
        };
      }
      return item;
    });
    return {
      version: 1,
      layout: parsed.layout || def.layout,
      activePaneId: parsed.activePaneId || def.activePaneId,
      panes: migratedPanes,
      watchlist: healedWatchlist,
      settings: { ...def.settings, ...(parsed.settings || {}) },
    };
  } catch {
    return createDefaultWorkspace();
  }
}

export function saveWorkspace(ws: PersistedWorkspace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ws));
  } catch {
    // ignore quota errors
  }
}

export function exportWorkspaceJSON(ws: PersistedWorkspace): void {
  const blob = new Blob([JSON.stringify(ws, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `prochart-workspace-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
