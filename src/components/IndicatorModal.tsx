import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { IndicatorConfig } from '../types/chart';
import { evaluateCustomFormula } from '../lib/indicators';

interface IndicatorModalProps {
  open: boolean;
  theme: 'dark' | 'light';
  indicators: IndicatorConfig[];
  onClose: () => void;
  onChange: (next: IndicatorConfig[]) => void;
}

const FORMULA_PRESETS = [
  { label: '이격도 20 (%)', name: 'Disparity 20', formula: '(close - sma(close, 20)) / sma(close, 20) * 100', overlay: false, color: '#22c55e' },
  { label: 'EMA 스프레드 (9-21)', name: 'EMA Spread', formula: 'ema(close, 9) - ema(close, 21)', overlay: false, color: '#f59e0b' },
  { label: '중간가 이동평균 (HLC3)', name: 'HLC3 SMA 14', formula: 'sma(hlc3, 14)', overlay: true, color: '#ec4899' },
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

export const IndicatorModal: React.FC<IndicatorModalProps> = ({
  open,
  theme,
  indicators,
  onClose,
  onChange,
}) => {
  const [customName, setCustomName] = useState('My Formula');
  const [customFormula, setCustomFormula] = useState('(close - sma(close, 20)) / sma(close, 20) * 100');
  const [customOverlay, setCustomOverlay] = useState(false);
  const [customColor, setCustomColor] = useState('#22c55e');
  const [formulaErr, setFormulaErr] = useState<string | null>(null);

  if (!open) return null;
  const isDark = theme === 'dark';

  const overlayInds = indicators.filter(i => i.overlay);
  const paneInds = indicators.filter(i => !i.overlay);

  const toggleInd = (id: string) => {
    onChange(indicators.map(i => (i.id === id ? { ...i, enabled: !i.enabled } : i)));
  };

  const updatePeriod = (id: string, val: number) => {
    const p = Math.max(2, Math.min(500, val || 14));
    onChange(
      indicators.map(i => {
        if (i.id !== id) return i;
        const nextName =
          i.type === 'SMA'
            ? `MA ${p}`
            : i.type === 'EMA'
            ? `EMA ${p}`
            : i.type === 'RSI'
            ? `RSI (${p})`
            : i.type === 'CRS'
            ? `CRS (${p}, ${i.signal ?? 90})`
            : i.name;
        return { ...i, period: p, name: nextName };
      })
    );
  };

  const updateSignal = (id: string, val: number) => {
    const s = Math.max(2, Math.min(300, val || 90));
    onChange(
      indicators.map(i => {
        if (i.id !== id) return i;
        const nextName = i.type === 'CRS' ? `CRS (${i.period ?? 365}, ${s})` : i.name;
        return { ...i, signal: s, name: nextName };
      })
    );
  };

  const removeInd = (id: string) => {
    onChange(indicators.filter(i => i.id !== id));
  };

  const addCustomMA = () => {
    const colors = ['#f59e0b', '#3b82f6', '#a855f7', '#06b6d4', '#ec4899', '#10b981'];
    const id = `ma_${Date.now()}`;
    onChange([
      {
        id,
        type: 'SMA',
        name: 'MA 120',
        period: 120,
        overlay: true,
        enabled: true,
        color: colors[indicators.length % colors.length],
        custom: true,
      },
      ...indicators,
    ]);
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

      <div className="flex items-center gap-2 shrink-0">
        {(ind.type === 'SMA' || ind.type === 'EMA' || ind.type === 'RSI') && (
          <label className="flex items-center gap-1 text-[11px] text-slate-400">
            기간
            <input
              type="number"
              min={2}
              max={300}
              value={ind.period ?? 14}
              onChange={e => updatePeriod(ind.id, parseInt(e.target.value, 10))}
              className={`w-14 px-1.5 py-0.5 rounded border font-mono text-xs ${
                isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
          </label>
        )}
        {ind.type === 'CRS' && (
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
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-12 px-3"
    >
      <div
        className={`w-full max-w-xl rounded-lg border shadow-2xl overflow-hidden flex flex-col max-h-[85vh] ${
          isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div>
            <h2 className="text-sm font-bold">지표 및 커스텀 수식 관리</h2>
            <p className="text-[11px] text-slate-400">
              오버랩 지표는 캔들에 겹쳐지고, 오실레이터 지표는 하단 독립 패널에 생성됩니다.
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-5 flex-1">
          {/* 1. Overlay Indicators */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-blue-400">1. 차트 오버랩 지표 (메인 캔들과 겹침)</h3>
              <button
                onClick={addCustomMA}
                className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-slate-700 hover:border-blue-500 transition"
              >
                <Plus className="w-3 h-3" /> MA 추가
              </button>
            </div>
            <div className="space-y-1.5">{overlayInds.map(renderRow)}</div>
          </div>

          {/* 2. Sub-Pane Indicators */}
          <div className={`pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <h3 className="text-xs font-bold text-blue-400 mb-2">2. 전문 지표 영역 (하단 독립 패널)</h3>
            <div className="space-y-1.5">{paneInds.map(renderRow)}</div>
          </div>

          {/* 3. Custom Formula Builder */}
          <div className={`pt-3 border-t space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-emerald-400">3. 사용자 커스텀 수식 지표 추가</h3>
              <span className="text-[10px] text-slate-400 font-mono">
                sma · ema · rsi · stdev · highest · lowest · shift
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
