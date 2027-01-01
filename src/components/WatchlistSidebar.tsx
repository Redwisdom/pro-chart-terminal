import React, { useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { MarketType, SymbolInfo, WatchlistQuote } from '../types/chart';

interface WatchlistSidebarProps {
  watchlist: SymbolInfo[];
  quotes: Record<string, WatchlistQuote>;
  activeSymbol: string;
  theme: 'dark' | 'light';
  fullWidth?: boolean;
  onSelectSymbol: (symbol: string) => void;
  onAddSymbol: (raw: string) => void;
  onRemoveSymbol: (symbol: string) => void;
  onRefreshQuotes: () => void;
}

export const WatchlistSidebar: React.FC<WatchlistSidebarProps> = ({
  watchlist,
  quotes,
  activeSymbol,
  theme,
  fullWidth = false,
  onSelectSymbol,
  onAddSymbol,
  onRemoveSymbol,
  onRefreshQuotes,
}) => {
  const [filter, setFilter] = useState<'ALL' | MarketType>('ALL');
  const [input, setInput] = useState('');

  const isDark = theme === 'dark';
  const filtered = watchlist.filter(s => filter === 'ALL' || s.market === filter);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const val = input.trim();
    if (!val) return;
    onAddSymbol(val);
    setInput('');
  };

  return (
    <aside
      className={`${
        fullWidth ? 'w-full flex-1' : 'w-64 shrink-0 border-l'
      } flex flex-col h-full text-xs ${
        isDark ? 'bg-[#111622] border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between px-3 py-2.5 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        <span className="font-bold tracking-tight text-xs">관심종목 (Watchlist)</span>
        <button
          onClick={onRefreshQuotes}
          title="시세 새로고침"
          className="p-1 rounded hover:bg-blue-500/15 text-slate-400 hover:text-blue-500 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Add Symbol Form */}
      <form
        onSubmit={handleAdd}
        className={`p-2 border-b flex gap-1.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}
      >
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="BTCKRW / BITHUMB:BTCKRW / AAPL / 005930"
          className={`flex-1 min-w-0 px-2.5 py-1.5 rounded border text-xs focus:outline-none focus:border-blue-500 ${
            isDark
              ? 'bg-[#0b0e14] border-slate-700 text-slate-100 placeholder-slate-500'
              : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
          }`}
        />
        <button
          type="submit"
          title="관심종목 추가"
          className="px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white shrink-0 transition"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </form>

      {/* Market Filter Tabs */}
      <div
        className={`grid grid-cols-4 gap-1 p-1.5 border-b text-[11px] ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        {(['ALL', 'CRYPTO', 'US', 'KR'] as const).map(cat => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`py-1.5 rounded font-medium transition ${
              filter === cat
                ? 'bg-blue-600 text-white'
                : isDark
                ? 'text-slate-400 hover:bg-slate-800'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            {cat === 'ALL' ? '전체' : cat === 'CRYPTO' ? '코인' : cat === 'US' ? '미국' : '한국'}
          </button>
        ))}
      </div>

      {/* List */}
      <div
        className={`flex-1 overflow-y-auto divide-y ${
          isDark ? 'divide-slate-800/60' : 'divide-slate-200'
        }`}
      >
        {filtered.map(item => {
          const q = quotes[item.symbol];
          const isSelected = item.symbol.toUpperCase() === activeSymbol.toUpperCase();
          const isUp = (q?.changePct ?? 0) >= 0;

          return (
            <div
              key={item.symbol}
              onClick={() => onSelectSymbol(item.symbol)}
              className={`group flex items-center justify-between px-3 ${
                fullWidth ? 'py-3' : 'py-2'
              } cursor-pointer transition ${
                isSelected
                  ? isDark
                    ? 'bg-blue-600/20 border-l-2 border-l-blue-500'
                    : 'bg-blue-50 border-l-2 border-l-blue-500'
                  : isDark
                  ? 'hover:bg-slate-800/50'
                  : 'hover:bg-slate-200/60'
              }`}
            >
              <div className="min-w-0 pr-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-xs truncate">{item.symbol}</span>
                  <span
                    className={`px-1 rounded text-[9px] font-semibold ${
                      item.market === 'CRYPTO'
                        ? isDark
                          ? 'bg-amber-500/20 text-amber-400'
                          : 'bg-amber-100 text-amber-700'
                        : item.market === 'US'
                        ? isDark
                          ? 'bg-blue-500/20 text-blue-400'
                          : 'bg-blue-100 text-blue-700'
                        : isDark
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {item.market}
                  </span>
                </div>
                <div className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {item.name}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right tabular-nums">
                  <div className="font-mono font-semibold text-xs">
                    {item.currency}
                    {q ? q.price.toLocaleString('en-US', {
                      minimumFractionDigits: item.decimals,
                      maximumFractionDigits: item.decimals,
                    }) : '--'}
                  </div>
                  <div
                    className={`font-mono text-[11px] ${
                      isUp
                        ? isDark
                          ? 'text-emerald-400'
                          : 'text-emerald-600'
                        : isDark
                        ? 'text-red-400'
                        : 'text-red-600'
                    }`}
                  >
                    {q ? `${isUp ? '+' : ''}${q.changePct.toFixed(2)}%` : '--'}
                  </div>
                </div>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    onRemoveSymbol(item.symbol);
                  }}
                  title="삭제"
                  className={`${
                    fullWidth ? 'opacity-70' : 'opacity-0 group-hover:opacity-100'
                  } p-1 rounded text-slate-400 hover:text-red-500 transition`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
