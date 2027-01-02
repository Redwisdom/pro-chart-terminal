import React, { useState } from 'react';
import { Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { IndicatorConfig } from '../types/chart';
import { evaluateCustomFormula } from '../lib/indicators';
import {
  S1_PRESET_LABELS,
  S2_PRESET_LABELS,
  S4_MODE_LABELS,
  type S1Preset,
  type S2Preset,
  type S4Mode,
} from '../lib/strategies';

interface IndicatorModalProps {
  open: boolean;
  theme: 'dark' | 'light';
  indicators: IndicatorConfig[];
  onClose: () => void;
  onChange: (next: IndicatorConfig[]) => void;
}

type MaKind = 'SMA' | 'SMMA' | 'EMA';

const MA_TYPE_LABELS: Record<MaKind, string> = {
  SMA: '일반 (SMA)',
  SMMA: 'SMMA',
  EMA: 'EMA',
};

const MA_COLORS = ['#10b981', '#f59e0b', '#3b82f6', '#a855f7', '#06b6d4', '#ec4899'];

const FORMULA_PRESETS = [
  { label: '이격도 20 (%)', name: 'Disparity 20', formula: '(close - sma(close, 20)) / sma(close, 20) * 100', overlay: false, color: '#22c55e' },
  { label: 'EMA 스프레드 (9-21)', name: 'EMA Spread', formula: 'ema(close, 9) - ema(close, 21)', overlay: false, color: '#f59e0b' },
  { label: 'SMMA 7 (Wilder)', name: 'SMMA 7', formula: 'smma(close, 7)', overlay: true, color: '#10b981' },
  { label: '20봉 고가 돌파선', name: 'Donchian High 20', formula: 'highest(high, 20)', overlay: true, color: '#06b6d4' },
];

const SAMPLE_BARS = Array.from({ length: 40 }, (_, i) => ({
  time: 1700000000 + i * 3600,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
  volume: 1000,
}));

function formatMaName(type: MaKind, period: number): string {
  if (type === 'SMMA') return `SMMA ${period}`;
  if (type === 'EMA') return `EMA ${period}`;
  return `MA ${period}`;
}

export const IndicatorModal: React.FC<IndicatorModalProps> = ({
  open,
  theme,
  indicators,
  onClose,
  onChange,
}) => {
  const [newMaType, setNewMaType] = useState<MaKind>('SMMA');
  const [newMaPeriod, setNewMaPeriod] = useState<number>(7);
  const [newMaColor, setNewMaColor] = useState<string>('#10b981');

  const [customName, setCustomName] = useState('My Formula');
  const [customFormula, setCustomFormula] = useState('(close - sma(close, 20)) / sma(close, 20) * 100');
  const [customOverlay, setCustomOverlay] = useState(false);
  const [customColor, setCustomColor] = useState('#22c55e');
  const [formulaErr, setFormulaErr] = useState<string | null>(null);

  if (!open) return null;
  const isDark = theme === 'dark';

  const isStrategyType = (t: IndicatorConfig['type']) => t === 'S1' || t === 'CRS' || t === 'S4';
  const strategyInds = indicators.filter(i => isStrategyType(i.type));
  const overlayInds = indicators.filter(i => i.overlay && !isStrategyType(i.type));
  const paneInds = indicators.filter(i => !i.overlay && !isStrategyType(i.type));

  const patchInd = (id: string, patch: Partial<IndicatorConfig>) => {
    onChange(indicators.map(i => (i.id === id ? { ...i, ...patch } : i)));
  };

  const toggleInd = (id: string) => {
    onChange(indicators.map(i => (i.id === id ? { ...i, enabled: !i.enabled } : i)));
  };

  const updatePeriod = (id: string, val: number) => {
    const p = Math.max(1, Math.min(500, val || 7));
    onChange(
      indicators.map(i => {
        if (i.id !== id) return i;
        const nextName =
          i.type === 'SMA' || i.type === 'SMMA' || i.type === 'EMA'
            ? formatMaName(i.type, p)
            : i.type === 'RSI'
            ? `RSI (${p})`
            : i.type === 'CRS'
            ? `S2: CRS (${p}, ${i.signal ?? 90})`
            : i.name;
        return { ...i, period: p, name: nextName };
      })
    );
  };

  const updateMaType = (id: string, nextType: MaKind) => {
    onChange(
      indicators.map(i => {
        if (i.id !== id) return i;
        const p = i.period ?? 20;
        return { ...i, type: nextType, name: formatMaName(nextType, p) };
      })
    );
  };

  const updateSignal = (id: string, val: number) => {
    const s = Math.max(2, Math.min(300, val || 90));
    onChange(
      indicators.map(i => {
        if (i.id !== id) return i;
        const nextName = i.type === 'CRS' ? `S2: CRS (${i.period ?? 365}, ${s})` : i.name;
        return { ...i, signal: s, name: nextName };
      })
    );
  };

  const removeInd = (id: string) => {
    onChange(indicators.filter(i => i.id !== id));
  };

  const addCustomMA = () => {
    const p = Math.max(1, Math.min(500, newMaPeriod || 7));
    const id = `${newMaType.toLowerCase()}_${Date.now()}`;
    onChange([
      {
        id,
        type: newMaType,
        name: formatMaName(newMaType, p),
        period: p,
        overlay: true,
        enabled: true,
        color: newMaColor,
        custom: true,
      },
      ...indicators,
    ]);
    setNewMaColor(MA_COLORS[(indicators.length + 1) % MA_COLORS.length]);
  };

  const addCustomFormula = () => {
    const check = evaluateCustomFormula(customFormula, SAMPLE_BARS);
    if (check.error) {
      setFormulaErr(check.error);
      return;
    }
    setFormulaErr(null);
    onChange([
      ...indicators,
      {
        id: `custom_${Date.now()}`,
        type: 'CUSTOM',
        name: customName.trim() || 'Custom Formula',
        formula: customFormula.trim(),
        overlay: customOverlay,
        enabled: true,
        color: customColor,
        custom: true,
      },
    ]);
  };

  const isMaType = (t: IndicatorConfig['type']): t is MaKind =>
    t === 'SMA' || t === 'SMMA' || t === 'EMA';

  const renderStrategyCard = (ind: IndicatorConfig) => {
    const presetMap =
      ind.type === 'S1'
        ? S1_PRESET_LABELS
        : ind.type === 'CRS'
        ? S2_PRESET_LABELS
        : S4_MODE_LABELS;
    const defaultPreset: string =
      ind.type === 'S1' ? 'atr_slope' : ind.type === 'CRS' ? 's2_only' : 'm2';
    const currentPreset = (ind.strategyPreset || defaultPreset) as S1Preset | S2Preset | S4Mode;
    const candidate = currentPreset === 'candidate_c';
    const desc = candidate ? '바이낸스 BTCUSDT·ETHUSDT 일반 4시간 확정봉 · 선물 CRS(365,90) · 현물 ATR 청산 BTC 70%, ETH 100% · 숏 TP는 선물 MA50의 90%' :
      ind.type === 'S1'
        ? '메인 차트 오버랩 · SMMA(7) / MA(50) + ATR 횡보 밴드 + 롱/숏/청산 마커'
        : ind.type === 'CRS'
        ? '메인 차트 배경 · 롱은 연녹색, 숏은 분홍색, 청산 후에는 기본색'
        : '하단 4 Stochastics 5선 리본(K676 · D19/38/156/500) + 메인 차트 마커';

    return (
      <div
        key={ind.id}
        className={`p-3 rounded-lg border space-y-2 ${
          ind.enabled
            ? isDark
              ? 'bg-blue-500/10 border-blue-500/40'
              : 'bg-blue-50/70 border-blue-300'
            : isDark
            ? 'bg-[#0b0e14] border-slate-800'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
            <input
              type="checkbox"
              checked={ind.enabled}
              onChange={() => toggleInd(ind.id)}
              className="accent-blue-500 w-4 h-4 mt-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ind.color }} />
                <span className="font-bold text-xs">{candidate ? 'S2 ATR C (365, 90)' : ind.name}</span>
                <span className="px-1.5 py-0.2 rounded text-[10px] bg-slate-500/20 text-slate-400">
                  {ind.overlay ? '오버랩' : '하단 패널'}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">{desc}</p>
            </div>
          </label>
        </div>

        {/* Strategy Mode & Direction Controls */}
        <div className="flex flex-wrap items-center gap-2 pl-6">
          <select
            value={currentPreset}
            onChange={e => patchInd(ind.id, { strategyPreset: e.target.value })}
            className={`flex-1 min-w-[180px] px-2 py-1 rounded border text-[11px] cursor-pointer ${
              isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {Object.entries(presetMap).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => patchInd(ind.id, { allowShort: !ind.allowShort })}
            className={`px-2 py-1 rounded border text-[11px] font-medium shrink-0 transition ${
              ind.allowShort
                ? 'border-red-500/50 bg-red-500/15 text-red-400'
                : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
            }`}
            title="롱 전용 / 양방향(롱·숏) 전환"
          >
            {ind.allowShort ? '양방향 (롱/숏)' : '현물/롱 전용'}
          </button>

          {ind.type === 'CRS' && !candidate && (
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <label className="flex items-center gap-1">
                봉수
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={ind.period ?? 365}
                  onChange={e => updatePeriod(ind.id, parseInt(e.target.value, 10))}
                  className={`w-14 px-1.5 py-0.5 rounded border font-mono text-xs ${
                    isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </label>
              <label className="flex items-center gap-1">
                EMA
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={ind.signal ?? 90}
                  onChange={e => updateSignal(ind.id, parseInt(e.target.value, 10))}
                  className={`w-12 px-1.5 py-0.5 rounded border font-mono text-xs ${
                    isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </label>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderRow = (ind: IndicatorConfig) => (
    <div
      key={ind.id}
      className={`flex items-center justify-between gap-2 px-3 py-2 rounded border ${
        isDark ? 'bg-[#0b0e14] border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
        <input
          type="checkbox"
          checked={ind.enabled}
          onChange={() => toggleInd(ind.id)}
          className="accent-blue-500 w-3.5 h-3.5"
        />
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ind.color }} />
        <div className="min-w-0">
          <div className="font-medium text-xs truncate">{ind.name}</div>
          {ind.formula && (
            <div className="text-[10px] font-mono text-slate-400 truncate">{ind.formula}</div>
          )}
        </div>
      </label>

      <div className="flex items-center gap-1.5 shrink-0">
        {isMaType(ind.type) && (
          <select
            value={ind.type}
            onChange={e => updateMaType(ind.id, e.target.value as MaKind)}
            title="이동평균 종류"
            className={`px-1.5 py-0.5 rounded border text-[11px] cursor-pointer ${
              isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <option value="SMA">일반</option>
            <option value="SMMA">SMMA</option>
            <option value="EMA">EMA</option>
          </select>
        )}
        {(isMaType(ind.type) || ind.type === 'RSI') && (
          <label className="flex items-center gap-1 text-[11px] text-slate-400">
            기간
            <input
              type="number"
              min={1}
              max={500}
              value={ind.period ?? 14}
              onChange={e => updatePeriod(ind.id, parseInt(e.target.value, 10))}
              className={`w-14 px-1.5 py-0.5 rounded border font-mono text-xs ${
                isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
          </label>
        )}
        {ind.custom && (
          <button
            onClick={() => removeInd(ind.id)}
            className="text-slate-400 hover:text-red-400 p-0.5"
            title="삭제"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-8 sm:pt-12 px-3"
    >
      <div
        className={`w-full max-w-xl rounded-lg border shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] ${
          isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b shrink-0 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div>
            <h2 className="text-sm font-bold">지표 · 전략 · 커스텀 수식 관리</h2>
            <p className="text-[11px] text-slate-400">
              내 트레이딩뷰 전략(S1·S2·S4)과 오버랩/오실레이터 지표를 자유롭게 켜고 끌 수 있습니다.
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-5 flex-1">
          {/* 0. My TradingView Strategies (S1, S2/Hybrid, S4) */}
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-500">
              <Sparkles className="w-3.5 h-3.5" />
              내 트레이딩뷰 전략 &amp; 지표 (S1 · S2 · S4)
            </h3>
            <div className="space-y-2">{strategyInds.map(renderStrategyCard)}</div>
          </div>

          {/* 1. Overlay Indicators */}
          <div className={`pt-3 border-t space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <h3 className="text-xs font-bold text-blue-500">1. 차트 오버랩 지표 (메인 캔들과 겹침)</h3>

            {/* Add MA Bar (일반 SMA / SMMA / EMA) */}
            <div
              className={`flex flex-wrap items-center gap-2 p-2.5 rounded-lg border ${
                isDark ? 'bg-[#0b0e14] border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <select
                value={newMaType}
                onChange={e => setNewMaType(e.target.value as MaKind)}
                className={`px-2 py-1 rounded border text-xs font-medium cursor-pointer ${
                  isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                }`}
              >
                {(Object.keys(MA_TYPE_LABELS) as MaKind[]).map(k => (
                  <option key={k} value={k}>
                    {MA_TYPE_LABELS[k]}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-[11px] text-slate-400">
                기간
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newMaPeriod}
                  onChange={e => setNewMaPeriod(parseInt(e.target.value, 10) || 1)}
                  className={`w-16 px-2 py-1 rounded border font-mono text-xs ${
                    isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </label>
              <input
                type="color"
                value={newMaColor}
                onChange={e => setNewMaColor(e.target.value)}
                title="선 색상"
                className="w-7 h-7 rounded border border-slate-600 bg-transparent cursor-pointer"
              />
              <button
                type="button"
                onClick={addCustomMA}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs ml-auto transition"
              >
                <Plus className="w-3.5 h-3.5" /> MA 추가
              </button>
            </div>

            <div className="space-y-1.5">{overlayInds.map(renderRow)}</div>
          </div>

          {/* 2. Sub-Pane Indicators */}
          <div className={`pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <h3 className="text-xs font-bold text-blue-500 mb-2">2. 전문 지표 영역 (하단 독립 패널)</h3>
            <div className="space-y-1.5">{paneInds.map(renderRow)}</div>
          </div>

          {/* 3. Custom Formula Builder */}
          <div className={`pt-3 border-t space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-emerald-500">3. 사용자 커스텀 수식 지표 추가</h3>
              <span className="text-[10px] text-slate-400 font-mono truncate">
                sma · smma · ema · rsi · crs · stdev
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {FORMULA_PRESETS.map(p => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setCustomName(p.name);
                    setCustomFormula(p.formula);
                    setCustomOverlay(p.overlay);
                    setCustomColor(p.color);
                    setFormulaErr(null);
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] border transition ${
                    isDark
                      ? 'border-slate-700 hover:border-blue-500 bg-[#0b0e14]'
                      : 'border-slate-300 hover:border-blue-500 bg-slate-50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={customName}
                onChange={e => setCustomName(e.target.value)}
                placeholder="지표 이름"
                className={`px-2.5 py-1.5 rounded border text-xs ${
                  isDark ? 'bg-[#0b0e14] border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <div className="flex items-center gap-2">
                <select
                  value={customOverlay ? 'overlay' : 'pane'}
                  onChange={e => setCustomOverlay(e.target.value === 'overlay')}
                  className={`flex-1 px-2 py-1.5 rounded border text-xs ${
                    isDark ? 'bg-[#0b0e14] border-slate-700' : 'bg-white border-slate-300'
                  }`}
                >
                  <option value="pane">하단 독립 패널</option>
                  <option value="overlay">메인 차트 오버랩</option>
                </select>
                <input
                  type="color"
                  value={customColor}
                  onChange={e => setCustomColor(e.target.value)}
                  className="w-8 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={customFormula}
                onChange={e => {
                  setCustomFormula(e.target.value);
                  setFormulaErr(null);
                }}
                placeholder="예: (close - sma(close, 20)) / sma(close, 20) * 100"
                className={`flex-1 px-2.5 py-1.5 rounded border font-mono text-xs ${
                  isDark ? 'bg-[#0b0e14] border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <button
                type="button"
                onClick={addCustomFormula}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shrink-0"
              >
                수식 추가
              </button>
            </div>
            {formulaErr && <div className="text-xs text-red-400">수식 오류: {formulaErr}</div>}
          </div>
        </div>
      </div>
    </div>
  );
};
