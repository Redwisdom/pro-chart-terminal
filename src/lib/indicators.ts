import type { BarData } from '../types/chart';

export function computeHeikinAshi(bars: BarData[]): BarData[] {
  const out: BarData[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    out.push({
      time: b.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: b.volume,
    });
  }
  return out;
}

export function calcSMA(values: (number | null)[], period: number): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  let validCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v != null && isFinite(v)) {
      sum += v;
      validCount++;
    }
    if (i >= p) {
      const old = values[i - p];
      if (old != null && isFinite(old)) {
        sum -= old;
        validCount--;
      }
    }
    if (i >= p - 1 && validCount === p) {
      out[i] = sum / p;
    }
  }
  return out;
}

export function calcEMA(values: (number | null)[], period: number): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(values.length).fill(null);
  const k = 2 / (p + 1);
  let ema: number | null = null;
  let seedSum = 0;
  let seedCount = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !isFinite(v)) continue;
    if (ema === null) {
      seedSum += v;
      seedCount++;
      if (seedCount === p) {
        ema = seedSum / p;
        out[i] = ema;
      }
    } else {
      ema = v * k + ema * (1 - k);
      out[i] = ema;
    }
  }
  return out;
}

/**
 * Smoothed Moving Average (SMMA / Wilder's RMA) — 1:1 match with TradingView ta.rma()
 */
export function calcSMMA(values: (number | null)[], period: number): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(values.length).fill(null);
  let rma: number | null = null;
  let seedSum = 0;
  let seedCount = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !isFinite(v)) continue;
    if (rma === null) {
      seedSum += v;
      seedCount++;
      if (seedCount === p) {
        rma = seedSum / p;
        out[i] = rma;
      }
    } else {
      rma = (rma * (p - 1) + v) / p;
      out[i] = rma;
    }
  }
  return out;
}

export function calcStdev(values: (number | null)[], period: number): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const mean = calcSMA(values, p);
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = p - 1; i < values.length; i++) {
    const m = mean[i];
    if (m == null) continue;
    let sq = 0;
    let ok = true;
    for (let j = i - p + 1; j <= i; j++) {
      const v = values[j];
      if (v == null) { ok = false; break; }
      const d = v - m;
      sq += d * d;
    }
    if (ok) out[i] = Math.sqrt(sq / p);
  }
  return out;
}

export function calcBB(values: number[], period = 20, mult = 2) {
  const mid = calcSMA(values, period);
  const sd = calcStdev(values, period);
  const upper = values.map((_, i) => (mid[i] != null && sd[i] != null ? mid[i]! + mult * sd[i]! : null));
  const lower = values.map((_, i) => (mid[i] != null && sd[i] != null ? mid[i]! - mult * sd[i]! : null));
  return { upper, mid, lower };
}

export function calcVWAP(bars: BarData[]): (number | null)[] {
  const out: (number | null)[] = [];
  let cumPV = 0;
  let cumVol = 0;
  for (const b of bars) {
    const tp = (b.high + b.low + b.close) / 3;
    cumPV += tp * b.volume;
    cumVol += b.volume;
    out.push(cumVol > 0 ? cumPV / cumVol : b.close);
  }
  return out;
}

export function calcRSI(values: (number | null)[], period = 14): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(values.length).fill(null);
  let gains = 0;
  let losses = 0;
  let avgGain: number | null = null;
  let avgLoss: number | null = null;
  let count = 0;

  for (let i = 1; i < values.length; i++) {
    const curr = values[i];
    const prev = values[i - 1];
    if (curr == null || prev == null) continue;
    const diff = curr - prev;
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;

    if (avgGain === null || avgLoss === null) {
      gains += g;
      losses += l;
      count++;
      if (count === p) {
        avgGain = gains / p;
        avgLoss = losses / p;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
    } else {
      avgGain = (avgGain * (p - 1) + g) / p;
      avgLoss = (avgLoss * (p - 1) + l) / p;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}

export function calcMACD(values: number[], fast = 12, slow = 26, signal = 9) {
  const emaFast = calcEMA(values, fast);
  const emaSlow = calcEMA(values, slow);
  const macd = values.map((_, i) =>
    emaFast[i] != null && emaSlow[i] != null ? emaFast[i]! - emaSlow[i]! : null
  );
  const sig = calcEMA(macd, signal);
  const hist = values.map((_, i) =>
    macd[i] != null && sig[i] != null ? macd[i]! - sig[i]! : null
  );
  return { macd, signal: sig, hist };
}

/**
 * Compounded Risk Score (CRS) — 1:1 port of hybrid_crs_smma_indicator.pine / crs_trend.py
 *
 * For bar t >= length:
 *   total    = sum_{i=1..length} (close[t] - close[t - i])
 *   absSum   = sum_{i=1..length} |close[t] - close[t - i]|
 *   crs[t]   = absSum > 0 ? (total / absSum) * 100 : 0
 *   signal   = TradingView-standard EMA(crs, signalPeriod)
 */
export function calcCRS(
  values: (number | null)[],
  length = 365,
  signalPeriod = 90
): { crs: (number | null)[]; signal: (number | null)[] } {
  const len = Math.max(2, Math.floor(length));
  const sigLen = Math.max(2, Math.floor(signalPeriod));
  const n = values.length;
  const crs: (number | null)[] = new Array(n).fill(null);

  for (let t = len; t < n; t++) {
    const cur = values[t];
    if (cur == null || !isFinite(cur)) continue;
    let total = 0;
    let absSum = 0;
    let valid = true;
    for (let i = 1; i <= len; i++) {
      const prev = values[t - i];
      if (prev == null || !isFinite(prev)) {
        valid = false;
        break;
      }
      const d = cur - prev;
      total += d;
      absSum += d >= 0 ? d : -d;
    }
    if (valid) {
      crs[t] = absSum > 0 ? (total / absSum) * 100 : 0;
    }
  }

  const signal = calcEMA(crs, sigLen);
  return { crs, signal };
}

function calcRollingExtremum(values: (number | null)[], period: number, mode: 'max' | 'min'): (number | null)[] {
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(values.length).fill(null);
  for (let i = p - 1; i < values.length; i++) {
    let ext = mode === 'max' ? -Infinity : Infinity;
    let ok = true;
    for (let j = i - p + 1; j <= i; j++) {
      const v = values[j];
      if (v == null) { ok = false; break; }
      ext = mode === 'max' ? Math.max(ext, v) : Math.min(ext, v);
    }
    if (ok) out[i] = ext;
  }
  return out;
}

// =========================================================================
// SAFE CUSTOM FORMULA ENGINE (No eval / Function constructor)
// Supports: open, high, low, close, volume, hl2, hlc3, ohlc4,
//           +, -, *, /, (, ), numbers,
//           sma(x, n), ema(x, n), rsi(x, n), stdev(x, n),
//           highest(x, n), lowest(x, n), abs(x), max(a, b), min(a, b),
//           shift(x, n)
// =========================================================================
type Token =
  | { type: 'NUM'; value: number }
  | { type: 'ID'; value: string }
  | { type: 'OP'; value: string }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' }
  | { type: 'COMMA' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) numStr += expr[i++];
      const num = parseFloat(numStr);
      if (isNaN(num)) throw new Error(`잘못된 숫자: ${numStr}`);
      tokens.push({ type: 'NUM', value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) id += expr[i++];
      tokens.push({ type: 'ID', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/'.includes(ch)) { tokens.push({ type: 'OP', value: ch }); i++; continue; }
    if (ch === '(') { tokens.push({ type: 'LPAREN' }); i++; continue; }
    if (ch === ')') { tokens.push({ type: 'RPAREN' }); i++; continue; }
    if (ch === ',') { tokens.push({ type: 'COMMA' }); i++; continue; }
    throw new Error(`지원하지 않는 문자: "${ch}"`);
  }
  return tokens;
}

export function evaluateCustomFormula(
  formula: string,
  bars: BarData[]
): { values: (number | null)[]; error?: string } {
  const trimmed = formula.trim();
  if (!trimmed) return { values: [], error: '수식을 입력하세요.' };
  const n = bars.length;
  if (n === 0) return { values: [] };

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const makeConst = (val: number): (number | null)[] => new Array(n).fill(val);

    const binOp = (a: (number | null)[], b: (number | null)[], op: string): (number | null)[] =>
      a.map((av, i) => {
        const bv = b[i];
        if (av == null || bv == null) return null;
        if (op === '+') return av + bv;
        if (op === '-') return av - bv;
        if (op === '*') return av * bv;
        if (op === '/') return bv === 0 ? null : av / bv;
        return null;
      });

    function parseExpr(): (number | null)[] {
      let left = parseTerm();
      while (peek()?.type === 'OP' && ((peek() as { type: 'OP'; value: string }).value === '+' || (peek() as { type: 'OP'; value: string }).value === '-')) {
        const op = (consume() as { type: 'OP'; value: string }).value;
        const right = parseTerm();
        left = binOp(left, right, op);
      }
      return left;
    }

    function parseTerm(): (number | null)[] {
      let left = parseUnary();
      while (peek()?.type === 'OP' && ((peek() as { type: 'OP'; value: string }).value === '*' || (peek() as { type: 'OP'; value: string }).value === '/')) {
        const op = (consume() as { type: 'OP'; value: string }).value;
        const right = parseUnary();
        left = binOp(left, right, op);
      }
      return left;
    }

    function parseUnary(): (number | null)[] {
      if (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '-') {
        consume();
        return parseUnary().map(v => (v == null ? null : -v));
      }
      if (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary(): (number | null)[] {
      const tok = peek();
      if (!tok) throw new Error('수식이 완전하지 않습니다.');
      if (tok.type === 'NUM') {
        consume();
        return makeConst(tok.value);
      }
      if (tok.type === 'LPAREN') {
        consume();
        const inner = parseExpr();
        if (peek()?.type !== 'RPAREN') throw new Error('닫는 괄호 ")"가 필요합니다.');
        consume();
        return inner;
      }
      if (tok.type === 'ID') {
        consume();
        // Function call
        if (peek()?.type === 'LPAREN') {
          consume();
          const args: (number | null)[][] = [];
          if (peek()?.type !== 'RPAREN') {
            args.push(parseExpr());
            while (peek()?.type === 'COMMA') {
              consume();
              args.push(parseExpr());
            }
          }
          if (peek()?.type !== 'RPAREN') throw new Error(`함수 ${tok.value}의 닫는 괄호가 필요합니다.`);
          consume();
          return evalFunc(tok.value, args);
        }
        // Variable
        switch (tok.value) {
          case 'open': case 'o': return bars.map(b => b.open);
          case 'high': case 'h': return bars.map(b => b.high);
          case 'low': case 'l': return bars.map(b => b.low);
          case 'close': case 'c': return bars.map(b => b.close);
          case 'volume': case 'vol': case 'v': return bars.map(b => b.volume);
          case 'hl2': return bars.map(b => (b.high + b.low) / 2);
          case 'hlc3': return bars.map(b => (b.high + b.low + b.close) / 3);
          case 'ohlc4': return bars.map(b => (b.open + b.high + b.low + b.close) / 4);
          default: throw new Error(`알 수 없는 변수: ${tok.value}`);
        }
      }
      throw new Error('예상치 못한 토큰입니다.');
    }

    function evalFunc(name: string, args: (number | null)[][]): (number | null)[] {
      const scalar = (arr: (number | null)[], def: number) => {
        const v = arr[arr.length - 1];
        return v != null && isFinite(v) ? v : def;
      };
      switch (name) {
        case 'sma':
          if (args.length < 2) throw new Error('sma(series, period) 인자가 2개 필요합니다.');
          return calcSMA(args[0], scalar(args[1], 14));
        case 'ema':
          if (args.length < 2) throw new Error('ema(series, period) 인자가 2개 필요합니다.');
          return calcEMA(args[0], scalar(args[1], 14));
        case 'smma':
        case 'rma':
          if (args.length < 2) throw new Error('smma(series, period) 인자가 2개 필요합니다.');
          return calcSMMA(args[0], scalar(args[1], 7));
        case 'rsi':
          if (args.length < 2) throw new Error('rsi(series, period) 인자가 2개 필요합니다.');
          return calcRSI(args[0], scalar(args[1], 14));
        case 'crs':
          if (args.length < 2) throw new Error('crs(series, length) 인자가 2개 필요합니다.');
          return calcCRS(args[0], scalar(args[1], 365), 90).crs;
        case 'stdev':
          if (args.length < 2) throw new Error('stdev(series, period) 인자가 2개 필요합니다.');
          return calcStdev(args[0], scalar(args[1], 20));
        case 'highest':
          if (args.length < 2) throw new Error('highest(series, period) 인자가 2개 필요합니다.');
          return calcRollingExtremum(args[0], scalar(args[1], 14), 'max');
        case 'lowest':
          if (args.length < 2) throw new Error('lowest(series, period) 인자가 2개 필요합니다.');
          return calcRollingExtremum(args[0], scalar(args[1], 14), 'min');
        case 'abs':
          if (args.length < 1) throw new Error('abs(x) 인자가 필요합니다.');
          return args[0].map(v => (v == null ? null : Math.abs(v)));
        case 'max':
          if (args.length < 2) throw new Error('max(a, b) 인자가 2개 필요합니다.');
          return args[0].map((v, i) => (v != null && args[1][i] != null ? Math.max(v, args[1][i]!) : null));
        case 'min':
          if (args.length < 2) throw new Error('min(a, b) 인자가 2개 필요합니다.');
          return args[0].map((v, i) => (v != null && args[1][i] != null ? Math.min(v, args[1][i]!) : null));
        case 'shift': {
          if (args.length < 2) throw new Error('shift(series, offset) 인자가 2개 필요합니다.');
          const offset = Math.max(0, Math.floor(scalar(args[1], 1)));
          return args[0].map((_, i) => (i - offset >= 0 ? args[0][i - offset] : null));
        }
        default:
          throw new Error(`알 수 없는 함수: ${name}()`);
      }
    }

    const result = parseExpr();
    if (pos < tokens.length) throw new Error('수식 끝에 처리되지 않은 문자가 있습니다.');
    return { values: result };
  } catch (err) {
    return { values: new Array(n).fill(null), error: err instanceof Error ? err.message : '수식 오류' };
  }
}
