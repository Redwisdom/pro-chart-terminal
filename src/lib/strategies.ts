import type { BarData } from '../types/chart';
import { calcCRS, calcEMA, calcSMA, calcSMMA } from './indicators';

export interface StrategySignalEvent {
  time: number;
  kind: 'long' | 'short' | 'exit';
  label: string;
  color: string;
}

export interface StrategyStatusBadge {
  tag: string;
  pos: 'LONG' | 'SHORT' | 'FLAT';
  detail: string;
}

// =========================================================================
// CORE HELPER INDICATORS (ATR, ADX/DMI, Stochastic — TradingView 1:1)
// =========================================================================
export function calcATR(bars: BarData[], period = 14): (number | null)[] {
  const tr: (number | null)[] = bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const prevC = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
  });
  return calcSMMA(tr, period);
}

export function calcADX(bars: BarData[], period = 14): (number | null)[] {
  const n = bars.length;
  const plusDM: (number | null)[] = new Array(n).fill(null);
  const minusDM: (number | null)[] = new Array(n).fill(null);
  const tr: (number | null)[] = new Array(n).fill(null);

  for (let i = 1; i < n; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    plusDM[i] = up > dn && up > 0 ? up : 0;
    minusDM[i] = dn > up && dn > 0 ? dn : 0;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
  }

  const smTR = calcSMMA(tr, period);
  const smPlus = calcSMMA(plusDM, period);
  const smMinus = calcSMMA(minusDM, period);

  const dx: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (smTR[i] == null || smPlus[i] == null || smMinus[i] == null || smTR[i] === 0) continue;
    const diP = (100 * smPlus[i]!) / smTR[i]!;
    const diM = (100 * smMinus[i]!) / smTR[i]!;
    const denom = diP + diM;
    dx[i] = denom === 0 ? 0 : (100 * Math.abs(diP - diM)) / denom;
  }
  return calcSMMA(dx, period);
}

export function calcStochRaw(bars: BarData[], periodK: number): (number | null)[] {
  const p = Math.max(1, Math.floor(periodK));
  const n = bars.length;
  const out: (number | null)[] = new Array(n).fill(null);
  for (let i = p - 1; i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - p + 1; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const rng = hi - lo;
    out[i] = rng === 0 ? 50 : ((bars[i].close - lo) / rng) * 100;
  }
  return out;
}

// =========================================================================
// S1: SMMA(7) / MA(50) 횡보장 필터 통합 지표 & 전략
// Exact port of pinescript/smma7_ma50_sideways_indicator.pine
// =========================================================================
export type S1Preset = 'atr_slope' | 'atr_10' | 'slope_only' | 'adx_slope' | 'none' | 'view_only';

export const S1_PRESET_LABELS: Record<S1Preset, string> = {
  atr_slope: 'ATR 0.8x + MA50 기울기 (균형 추천)',
  atr_10: 'ATR 밴드 1.0x (횡보 방어 최강)',
  slope_only: 'MA50 기울기 6봉 (초심플)',
  adx_slope: 'ADX ≥ 20 + MA50 기울기',
  none: '필터 없음 (단순 교차)',
  view_only: '지표만 보기 (시그널 끔)',
};

export interface S1Result {
  smma: (number | null)[];
  ma: (number | null)[];
  upperBand: (number | null)[];
  lowerBand: (number | null)[];
  signals: StrategySignalEvent[];
  status: StrategyStatusBadge | null;
}

export function computeS1Strategy(
  bars: BarData[],
  preset: S1Preset = 'atr_slope',
  allowShort = true,
  smmaLen = 7,
  maLen = 50
): S1Result {
  const closes = bars.map(b => b.close);
  const smma = calcSMMA(closes, smmaLen);
  const ma = calcSMA(closes, maLen);
  const atr = calcATR(bars, 14);
  const adx = preset === 'adx_slope' ? calcADX(bars, 14) : new Array(bars.length).fill(null);

  const useAtrBand = preset === 'atr_slope' || preset === 'atr_10';
  const atrMult = preset === 'atr_10' ? 1.0 : 0.8;
  const useSlope = preset === 'atr_slope' || preset === 'slope_only' || preset === 'adx_slope';
  const slopeBars = 6;
  const useAdx = preset === 'adx_slope';
  const adxMin = 20.0;

  const upperBand: (number | null)[] = bars.map((_, i) =>
    useAtrBand && ma[i] != null && atr[i] != null ? ma[i]! + atrMult * atr[i]! : null
  );
  const lowerBand: (number | null)[] = bars.map((_, i) =>
    useAtrBand && ma[i] != null && atr[i] != null ? ma[i]! - atrMult * atr[i]! : null
  );

  const signals: StrategySignalEvent[] = [];
  if (preset === 'view_only') {
    return { smma, ma, upperBand, lowerBand, signals, status: null };
  }

  let state = 0;
  let seenCross = false;

  for (let i = 1; i < bars.length; i++) {
    const s = smma[i];
    const m = ma[i];
    const ps = smma[i - 1];
    const pm = ma[i - 1];
    if (s == null || m == null) continue;

    const prevState = state;
    const crossedUp = ps != null && pm != null && ps <= pm && s > m;
    const crossedDn = ps != null && pm != null && ps >= pm && s < m;
    if (crossedUp || crossedDn) seenCross = true;

    const curSide = s > m ? 1 : s < m ? -1 : 0;

    // 1) Exit on opposite cross
    if (state === 1 && curSide < 0) state = 0;
    else if (state === -1 && curSide > 0) state = 0;

    // 2) Filtered entry
    if (state === 0 && seenCross && curSide !== 0) {
      const maPrev = i >= slopeBars ? ma[i - slopeBars] : null;
      const slopeUp = maPrev != null && m > maPrev;
      const slopeDn = maPrev != null && m < maPrev;

      const allows = (dir: 1 | -1): boolean => {
        if (useAdx && (adx[i] == null || adx[i]! < adxMin)) return false;
        if (useAtrBand) {
          if (atr[i] == null) return false;
          if (dir > 0 ? s - m <= atrMult * atr[i]! : m - s <= atrMult * atr[i]!) return false;
        }
        if (useSlope && (dir > 0 ? !slopeUp : !slopeDn)) return false;
        return true;
      };

      if (curSide === 1 && allows(1)) state = 1;
      else if (curSide === -1 && allowShort && allows(-1)) state = -1;
    }

    if (state === 1 && prevState !== 1) {
      signals.push({ time: bars[i].time, kind: 'long', label: 'S1 LONG', color: '#16a34a' });
    } else if (state === -1 && prevState !== -1) {
      signals.push({ time: bars[i].time, kind: 'short', label: 'S1 SHORT', color: '#dc2626' });
    } else if (state === 0 && prevState !== 0) {
      signals.push({ time: bars[i].time, kind: 'exit', label: 'S1 EXIT', color: '#f59e0b' });
    }
  }

  const last = bars.length - 1;
  const dirTxt =
    smma[last] != null && ma[last] != null
      ? smma[last]! > ma[last]!
        ? '상방배열'
        : '하방배열'
      : '워밍업';

  return {
    smma,
    ma,
    upperBand,
    lowerBand,
    signals,
    status: {
      tag: 'S1',
      pos: state === 1 ? 'LONG' : state === -1 ? 'SHORT' : 'FLAT',
      detail: dirTxt,
    },
  };
}

// =========================================================================
// S2 / HYBRID: CRS(365, 90) + SMMA/MA Mix Strategy
// Exact port of pinescript/hybrid_crs_smma_indicator.pine
// =========================================================================
export type S2Preset = 'candidate_c' | 's2_only' | 'hyb_a' | 'hyb_b' | 'hyb_c' | 'view_only';

export const S2_PRESET_LABELS: Record<S2Preset, string> = {
  candidate_c: 'S2 ATR C (BTC·ETH 4H)',
  s2_only: 'S2 단독: CRS ±50 + 0선 청산',
  hyb_a: '하이브리드 A: CRS>0 + SMMA/MA + 기울기',
  hyb_b: '하이브리드 B: CRS±50·EMA + SMMA/MA 청산',
  hyb_c: '하이브리드 C: CRS±25·EMA + 2중확인 청산',
  view_only: '지표만 보기 (시그널 끔)',
};

export interface CrsHolding {
  from: number;
  to: number; // exclusive bar index
  side: 'long' | 'short';
}

export interface S2Result {
  stop?: (number | null)[];
  target?: (number | null)[];
  holdings: CrsHolding[];
  crs: (number | null)[];
  signal: (number | null)[];
  signals: StrategySignalEvent[];
  status: StrategyStatusBadge | null;
}

export function computeS2Strategy(
  bars: BarData[],
  preset: Exclude<S2Preset, 'candidate_c'> = 's2_only',
  allowShort = false,
  crsLen = 365,
  crsAvgLen = 90
): S2Result {
  const closes = bars.map(b => b.close);
  const { crs, signal } = calcCRS(closes, crsLen, crsAvgLen);

  const signals: StrategySignalEvent[] = [];
  const holdings: CrsHolding[] = [];
  if (preset === 'view_only') {
    return { crs, signal, signals, holdings, status: null };
  }

  const smma = calcSMMA(closes, 7);
  const ma = calcSMA(closes, 50);
  const slopeBars = 6;

  let pos = 0;
  for (let i = 0; i < bars.length; i++) {
    const cr = crs[i];
    const crEma = signal[i];
    const s = smma[i];
    const m = ma[i];
    if (cr == null || crEma == null || s == null || m == null) continue;

    const prevPos = pos;

    // 1) Exit rules
    if (pos === 1) {
      let exitLong = false;
      if (preset === 's2_only') exitLong = cr <= 0;
      else if (preset === 'hyb_c') exitLong = (s < m && cr < crEma) || cr <= 0;
      else exitLong = s < m || cr <= 0;
      if (exitLong) pos = 0;
    } else if (pos === -1) {
      let exitShort = false;
      if (preset === 's2_only') exitShort = cr >= 0;
      else if (preset === 'hyb_c') exitShort = (s > m && cr > crEma) || cr >= 0;
      else exitShort = s > m || cr >= 0;
      if (exitShort) pos = 0;
    }

    // 2) Entry rules (when flat)
    if (pos === 0) {
      const maPrev = i >= slopeBars ? ma[i - slopeBars] : null;
      const slopeUp = maPrev != null && m > maPrev;
      const slopeDn = maPrev != null && m < maPrev;

      let longCond = false;
      let shortCond = false;
      if (preset === 'hyb_a') {
        longCond = s > m && slopeUp && cr > 0;
        shortCond = s < m && slopeDn && cr < 0;
      } else if (preset === 'hyb_b') {
        longCond = s > m && cr >= 50 && cr > crEma;
        shortCond = s < m && cr <= -50 && cr < crEma;
      } else if (preset === 'hyb_c') {
        longCond = s > m && cr >= 25 && cr > crEma;
        shortCond = s < m && cr <= -25 && cr < crEma;
      } else {
        longCond = cr >= 50 && cr > crEma;
        shortCond = cr <= -50 && cr < crEma;
      }

      if (longCond) pos = 1;
      else if (shortCond && allowShort) pos = -1;
    }

    // A reversal can change sides directly without a separate exit event.
    if (pos !== prevPos) {
      if (prevPos !== 0) holdings[holdings.length - 1].to = i;
      if (pos !== 0) holdings.push({ from: i, to: bars.length, side: pos === 1 ? 'long' : 'short' });
    }

    if (prevPos === 0 && pos === 1) {
      signals.push({ time: bars[i].time, kind: 'long', label: 'S2 매수', color: '#059669' });
    } else if (prevPos === 0 && pos === -1) {
      signals.push({ time: bars[i].time, kind: 'short', label: 'S2 숏', color: '#dc2626' });
    } else if (prevPos !== 0 && pos === 0) {
      signals.push({ time: bars[i].time, kind: 'exit', label: 'S2 청산', color: '#d97706' });
    }
  }

  const lastCr = crs[bars.length - 1];
  return {
    crs,
    holdings,
    signal,
    signals,
    status: {
      tag: preset === 's2_only' ? 'S2' : preset.toUpperCase(),
      pos: pos === 1 ? 'LONG' : pos === -1 ? 'SHORT' : 'FLAT',
      detail: lastCr != null ? `CRS ${lastCr >= 0 ? '+' : ''}${lastCr.toFixed(1)}` : '워밍업',
    },
  };
}

// =========================================================================
// S4: 4 Stochastics Ribbon v6 (YSLee)
// Exact port of pinescript/four_stoch_ribbon_indicator.pine
// =========================================================================
export type S4Mode = 'm1' | 'm2' | 'm3' | 'm4' | 'view_only';

export const S4_MODE_LABELS: Record<S4Mode, string> = {
  m2: 'M2: Ribbon Trend (D2xD1 Hold)',
  m1: 'M1: Ribbon Fast (D3xD2 Exit)',
  m3: 'M3: Pullback Swing (D3<=40)',
  m4: 'M4: Macro Cross (D2xD1)',
  view_only: '지표만 보기 (원본 5선)',
};

export interface S4Result {
  k1: (number | null)[];
  d1: (number | null)[];
  d2: (number | null)[];
  d3: (number | null)[];
  d4: (number | null)[];
  signals: StrategySignalEvent[];
  status: StrategyStatusBadge | null;
}

export function computeS4Strategy(
  bars: BarData[],
  mode: S4Mode = 'm2',
  allowShort = false
): S4Result {
  const rawK = calcStochRaw(bars, 676);
  const k1 = calcEMA(rawK, 1);
  const d1 = calcSMA(k1, 156);
  const k2 = calcSMA(rawK, 1);
  const d2 = calcSMA(k2, 38);
  const k3 = calcSMA(rawK, 1);
  const d3 = calcSMA(k3, 19);
  const k4 = calcSMA(rawK, 1);
  const d4 = calcSMA(k4, 500);

  const signals: StrategySignalEvent[] = [];
  const pbLow = 40.0;
  const pbOverbought = 80.0;
  const pbLookback = 30;

  let posState = 0;
  let reachedExtreme = false;

  if (mode !== 'view_only') {
    for (let i = 1; i < bars.length; i++) {
      const vk1 = k1[i], vd1 = d1[i], vd2 = d2[i], vd3 = d3[i], vd4 = d4[i];
      if (vk1 == null || vd1 == null || vd2 == null || vd3 == null || vd4 == null) continue;

      const prevState = posState;
      const macroUp = vd1 > vd4;
      const macroDn = vd1 < vd4;

      // Exit logic
      if (posState === 1) {
        if (mode === 'm1') {
          if (vd3 < vd2 || !macroUp) posState = 0;
        } else if (mode === 'm2' || mode === 'm4') {
          if (vd2 < vd1 || !macroUp) posState = 0;
        } else if (mode === 'm3') {
          if (vd3 >= pbOverbought) reachedExtreme = true;
          if ((reachedExtreme && vd3 < vd2) || !macroUp) {
            posState = 0;
            reachedExtreme = false;
          }
        }
      } else if (posState === -1) {
        if (mode === 'm1') {
          if (vd3 > vd2 || !macroDn) posState = 0;
        } else if (mode === 'm2' || mode === 'm4') {
          if (vd2 > vd1 || !macroDn) posState = 0;
        } else if (mode === 'm3') {
          if (vd3 <= 100 - pbOverbought) reachedExtreme = true;
          if ((reachedExtreme && vd3 > vd2) || !macroDn) {
            posState = 0;
            reachedExtreme = false;
          }
        }
      }

      // Entry logic (when flat)
      if (posState === 0) {
        if (mode === 'm1' || mode === 'm2') {
          if (macroUp && vd3 > vd2 && vk1 > vd3) posState = 1;
          else if (allowShort && macroDn && vd3 < vd2 && vk1 < vd3) posState = -1;
        } else if (mode === 'm3') {
          const pd3 = d3[i - 1], pd2 = d2[i - 1];
          const crossUp32 = pd3 != null && pd2 != null && pd3 <= pd2 && vd3 > vd2;
          const crossDn32 = pd3 != null && pd2 != null && pd3 >= pd2 && vd3 < vd2;
          let d3MinWin = Infinity;
          let d3MaxWin = -Infinity;
          for (let j = Math.max(0, i - pbLookback + 1); j <= i; j++) {
            if (d3[j] != null) {
              if (d3[j]! < d3MinWin) d3MinWin = d3[j]!;
              if (d3[j]! > d3MaxWin) d3MaxWin = d3[j]!;
            }
          }
          if (macroUp && crossUp32 && d3MinWin <= pbLow) {
            posState = 1;
            reachedExtreme = vd3 >= pbOverbought;
          } else if (allowShort && macroDn && crossDn32 && d3MaxWin >= 100 - pbLow) {
            posState = -1;
            reachedExtreme = vd3 <= 100 - pbOverbought;
          }
        } else if (mode === 'm4') {
          if (macroUp && vd2 > vd1) posState = 1;
          else if (allowShort && macroDn && vd2 < vd1) posState = -1;
        }
      }

      if (posState === 1 && prevState !== 1) {
        signals.push({ time: bars[i].time, kind: 'long', label: 'S4 LONG', color: '#16a34a' });
      } else if (posState === -1 && prevState !== -1) {
        signals.push({ time: bars[i].time, kind: 'short', label: 'S4 SHORT', color: '#dc2626' });
      } else if (posState === 0 && prevState !== 0) {
        signals.push({ time: bars[i].time, kind: 'exit', label: 'S4 EXIT', color: '#f59e0b' });
      }
    }
  }

  const last = bars.length - 1;
  let score = 0;
  const ready = d4[last] != null && d1[last] != null && d2[last] != null && d3[last] != null && k1[last] != null;
  if (ready) {
    if (k1[last]! > d3[last]!) score++;
    if (d3[last]! > d2[last]!) score++;
    if (d2[last]! > d1[last]!) score++;
    if (d1[last]! > d4[last]!) score++;
  }

  return {
    k1,
    d1,
    d2,
    d3,
    d4,
    signals,
    status:
      mode === 'view_only'
        ? null
        : {
            tag: `S4 ${mode.toUpperCase()}`,
            pos: posState === 1 ? 'LONG' : posState === -1 ? 'SHORT' : 'FLAT',
            detail: ready ? `${score}/4` : '워밍업(1,176봉+)',
          },
  };
}
