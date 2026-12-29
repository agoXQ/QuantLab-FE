type Value = number | null;

interface IndicatorBar {
  bar_index: number;
  close: number;
  high: number;
  low: number;
  volume?: number | null;
}

interface CalculatedSeries {
  label: string;
  color: string;
  kind: 'line' | 'histogram' | 'area' | 'volume';
  values: Value[];
}

interface IndicatorDefinition {
  label: string;
  title: string;
  calculate: (bars: readonly IndicatorBar[]) => CalculatedSeries[];
}

export type IndicatorSeries = Omit<CalculatedSeries, 'values'> & {
  values: ReadonlyMap<number, Value>;
};

const yellow = '#f0b90b';
const blue = '#59c7ff';
const purple = '#c49af3';
const pink = '#f08c8b';
const green = '#16c784';
export const negativeHistogramColor = '#ea3943';
const lineColors = [yellow, blue, purple, pink];

const closePrices = (bars: readonly IndicatorBar[]) => bars.map(({ close }) => close);

function line(label: string, color: string, values: Value[]): CalculatedSeries {
  return { label, color, kind: 'line', values };
}

function mean(values: readonly number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function movingAverage(values: readonly number[], period: number): Value[] {
  return values.map((_, i) => (i + 1 < period ? null : mean(values.slice(i + 1 - period, i + 1))));
}

function exponentialAverage(values: readonly Value[], period: number): Value[] {
  const alpha = 2 / (period + 1);
  let count = 0;
  let sum = 0;
  let previous = 0;
  return values.map((value) => {
    if (value == null) {
      count = 0;
      sum = 0;
      return null;
    }
    if (count < period) {
      count += 1;
      sum += value;
      if (count < period) return null;
      previous = sum / period;
    } else {
      previous = alpha * value + (1 - alpha) * previous;
    }
    return previous;
  });
}

function bollinger(bars: readonly IndicatorBar[], period: number, multiplier: number) {
  const closes = closePrices(bars);
  const middle = movingAverage(closes, period);
  const width = middle.map((average, i) => {
    if (average == null) return null;
    const window = closes.slice(i + 1 - period, i + 1);
    const sumSquares = window.reduce((total, value) => total + (value - average) ** 2, 0);
    return multiplier * Math.sqrt(sumSquares / (period - 1));
  });
  return [
    line('中轨', yellow, middle),
    line(
      '上轨',
      blue,
      middle.map((value, i) => (value == null ? null : value + width[i]!)),
    ),
    line(
      '下轨',
      purple,
      middle.map((value, i) => (value == null ? null : value - width[i]!)),
    ),
  ];
}

function macd(bars: readonly IndicatorBar[], fast: number, slow: number, signal: number): CalculatedSeries[] {
  const closes = closePrices(bars);
  const fastAverage = exponentialAverage(closes, fast);
  const slowAverage = exponentialAverage(closes, slow);
  const dif = slowAverage.map((value, i) =>
    value == null || fastAverage[i] == null ? null : fastAverage[i]! - value,
  );
  const dea = exponentialAverage(dif, signal);
  return [
    {
      label: 'MACD',
      color: green,
      kind: 'histogram',
      values: dea.map((value, i) => (value == null ? null : 2 * (dif[i]! - value))),
    },
    line('DIF', yellow, dif),
    line('DEA', blue, dea),
  ];
}

function kdj(bars: readonly IndicatorBar[], period: number, kPeriod: number, dPeriod: number) {
  let k = 50;
  let d = 50;
  const kValues: Value[] = [];
  const dValues: Value[] = [];
  const jValues: Value[] = [];
  bars.forEach((bar, i) => {
    if (i + 1 < period) {
      kValues.push(null);
      dValues.push(null);
      jValues.push(null);
      return;
    }
    const window = bars.slice(i + 1 - period, i + 1);
    const high = Math.max(...window.map((value) => value.high));
    const low = Math.min(...window.map((value) => value.low));
    const rsv = high === low ? 50 : (100 * (bar.close - low)) / (high - low);
    k += (rsv - k) / kPeriod;
    d += (k - d) / dPeriod;
    kValues.push(k);
    dValues.push(d);
    jValues.push(3 * k - 2 * d);
  });
  return [line('K', yellow, kValues), line('D', blue, dValues), line('J', purple, jValues)];
}

function relativeStrength(values: readonly number[], period: number): Value[] {
  let gain = 0;
  let loss = 0;
  return values.map((value, i) => {
    if (i === 0) return null;
    const change = value - values[i - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (i <= period) {
      gain += up / period;
      loss += down / period;
      if (i < period) return null;
    } else {
      gain += (up - gain) / period;
      loss += (down - loss) / period;
    }
    return loss === 0 ? (gain === 0 ? 50 : 100) : (100 * gain) / (gain + loss);
  });
}

function periodLines(
  label: string,
  periods: readonly number[],
  calculate: (values: number[], period: number) => Value[],
): IndicatorDefinition {
  return {
    label,
    title: `${label}(${periods.join(', ')})`,
    calculate: (bars) => {
      const closes = closePrices(bars);
      return periods.map((period, index) =>
        line(`${label}${period}`, lineColors[index], calculate(closes, period)),
      );
    },
  };
}

function withParameters(
  label: string,
  periods: readonly number[],
  calculate: IndicatorDefinition['calculate'],
): IndicatorDefinition {
  return { label, title: `${label}(${periods.join(', ')})`, calculate };
}

const bollParameters = [20, 2] as const;
const macdParameters = [12, 26, 9] as const;
const kdjParameters = [9, 3, 3] as const;

export function movingAverageIndicator(periods: readonly number[]) {
  return periodLines('MA', periods, movingAverage);
}

export const mainIndicators = {
  none: { label: '无', title: '无', calculate: () => [] },
  ma: movingAverageIndicator([5, 10, 20, 60]),
  ema: periodLines('EMA', [12, 26], exponentialAverage),
  boll: withParameters('BOLL', bollParameters, (bars) => bollinger(bars, ...bollParameters)),
} satisfies Record<string, IndicatorDefinition>;

export type MainIndicator = keyof typeof mainIndicators;

export interface StockMainConfig {
  version: 1;
  selected: MainIndicator;
  ma: number[];
  ema: number[];
  boll: { period: number; multiplier: number };
}

// Individual stocks can customize a definition without modifying training or replay.
export function stockMainIndicator(config: StockMainConfig): IndicatorDefinition {
  switch (config.selected) {
    case 'none': return mainIndicators.none;
    case 'ma': return movingAverageIndicator(config.ma);
    case 'ema': return periodLines('EMA', config.ema, exponentialAverage);
    case 'boll': {
      const { period, multiplier } = config.boll;
      return withParameters('BOLL', [period, multiplier], (bars) => bollinger(bars, period, multiplier));
    }
  }
}

export const secondaryIndicators = {
  volume: {
    label: '成交量',
    title: '成交量',
    calculate: (bars) => [
      {
        label: '成交量',
        kind: 'volume',
        color: blue,
        values: bars.map((bar) => bar.volume ?? null),
      },
    ],
  },
  macd: withParameters('MACD', macdParameters, (bars) => macd(bars, ...macdParameters)),
  kdj: withParameters('KDJ', kdjParameters, (bars) => kdj(bars, ...kdjParameters)),
  rsi: periodLines('RSI', [6, 12, 24], relativeStrength),
} satisfies Record<string, IndicatorDefinition>;

export const williamsRIndicator = withParameters('WR', [14], (bars) => {
  const period = 14;
  const values = bars.map((bar, i) => {
    if (i + 1 < period) return null;
    const window = bars.slice(i + 1 - period, i + 1);
    const high = Math.max(...window.map((item) => item.high));
    const low = Math.min(...window.map((item) => item.low));
    return high === low ? 0 : (100 * (high - bar.close)) / (high - low);
  });
  return [line('WR14', yellow, values)];
});

export const averageTrueRangeIndicator = withParameters('ATR', [14], (bars) => {
  const period = 14;
  let average = 0;
  const values = bars.map(({ high, low }, i) => {
    const previousClose = bars[i - 1]?.close ?? bars[i].close;
    const range = Math.max(high - low, Math.abs(high - previousClose), Math.abs(low - previousClose));
    if (i < period) {
      average += range / period;
      return i + 1 === period ? average : null;
    }
    average += (range - average) / period;
    return average;
  });
  return [line('ATR14', yellow, values)];
});

export function calculateIndicator(
  definition: IndicatorDefinition,
  bars: readonly IndicatorBar[],
): IndicatorSeries[] {
  return definition.calculate(bars).map(({ values, ...series }) => ({
    ...series,
    values: new Map(bars.map((bar, index) => [bar.bar_index, values[index]])),
  }));
}

export const externalIds = [
  'breadth',
  'relative',
  'flow',
  'pressure',
  'turnover',
  'resonance',
  'sentiment',
  'valuation',
  'chips',
  'winner',
  'margin',
  'limit',
  'top',
] as const;
export const chartDefinitions: Record<string, IndicatorDefinition> = {
  ...secondaryIndicators,
  wr: williamsRIndicator,
  atr: averageTrueRangeIndicator,
};
export const paneKeys = [
  'volume',
  'macd',
  'kdj',
  'rsi',
  'wr',
  'atr',
  'cci',
  'obv',
  'bias',
  'roc',
  'breakout',
  'rhythm',
  'efficiency',
  'squeeze',
  'spread',
  'drawdown',
  ...externalIds,
];
export function readPanes(input: unknown, legacy?: string): string[] {
  if (
    Array.isArray(input) &&
    input.length <= 4 &&
    new Set(input).size === input.length &&
    input.every((x) => paneKeys.includes(x))
  )
    return input;
  if (input == null && legacy && paneKeys.slice(1, 6).includes(legacy)) return ['volume', legacy];
  return legacy && legacy !== 'volume' ? ['volume', 'macd'] : ['volume'];
}
export function resizePanes(ids: string[], n: number) {
  return Number.isInteger(n) && n >= 0 && n <= 4 ? [...new Set([...ids, ...paneKeys])].slice(0, n) : ids;
}
const ratio = (n: number, d: number) => (d ? (100 * n) / d : null);
function single(
  label: string,
  calc: (bars: readonly IndicatorBar[]) => Value[],
  kind: CalculatedSeries['kind'] = 'line',
): IndicatorDefinition {
  return { label, title: label, calculate: (bars) => [{ ...line(label, blue, calc(bars)), kind }] };
}
function rolling(a: readonly number[], n: number, f: (window: number[]) => number | null) {
  return a.map((_, i) => (i < n - 1 ? null : f(a.slice(i + 1 - n, i + 1))));
}
chartDefinitions.cci = single('CCI14', (bars) =>
  rolling(
    bars.map((b) => (b.high + b.low + b.close) / 3),
    14,
    (w) => {
      const m = mean(w),
        dev = mean(w.map((v) => Math.abs(v - m)));
      return dev ? (w[13] - m) / (0.015 * dev) : null;
    },
  ),
);
chartDefinitions.obv = single('OBV', (bars) => {
  let total: Value = 0;
  return bars.map(({ close, volume }, i): Value => {
    if (!i || close === bars[i - 1].close) return total;
    total = volume == null || total == null ? null : total + Math.sign(close - bars[i - 1].close) * volume;
    return total;
  });
});
chartDefinitions.bias = {
  label: 'BIAS',
  title: 'BIAS(6,12,24)',
  calculate: (bars) =>
    [6, 12, 24].map((n, i) =>
      line(
        'B' + n,
        lineColors[i],
        movingAverage(closePrices(bars), n).map((m, j) => (m ? ratio(bars[j].close - m, m) : null)),
      ),
    ),
};
chartDefinitions.roc = single('ROC12', (bars) =>
  bars.map((b, i) => (i < 12 ? null : ratio(b.close - bars[i - 12].close, bars[i - 12].close))),
);
chartDefinitions.breakout = single(
  '距前高%',
  (bars) => {
    let peak = 0,
      end = -1;
    return bars.map((b, i) => {
      if (i < 20) return null;
      if (i > end) {
        peak = Math.max(...bars.slice(i - 20, i).map((x) => x.high));
        if (b.close <= peak) return null;
        end = i + 5;
      }
      return ratio(b.close - peak, peak);
    });
  },
  'histogram',
);
chartDefinitions.rhythm = single(
  '量比',
  (bars) =>
    bars.map((b, i) => {
      if (i < 20 || b.volume == null) return null;
      const m = mean(bars.slice(i - 20, i).map((x) => x.volume ?? NaN));
      return m ? b.volume / m : null;
    }),
  'histogram',
);
chartDefinitions.efficiency = single('效率', (bars) =>
  rolling(closePrices(bars), 11, (w) =>
    ratio(
      w[10] - w[0],
      w.slice(1).reduce((s, c, i) => s + Math.abs(c - w[i]), 0),
    ),
  ),
);
chartDefinitions.squeeze = single('分位%', (bars) => {
  const sd = rolling(closePrices(bars), 11, (w) => {
    const r = w.slice(1).map((v, i) => v / w[i] - 1),
      m = mean(r);
    return Math.sqrt(mean(r.map((v) => (v - m) ** 2)));
  });
  return rolling(
    sd.map((v) => v ?? NaN),
    120,
    (w) => (w.every(Number.isFinite) ? (100 * w.filter((x) => x <= w[119]).length) / 120 : null),
  );
});
chartDefinitions.spread = single('离散%', (bars) =>
  rolling(closePrices(bars), 20, (w) => {
    const ms = [5, 10, 20].map((n) => mean(w.slice(-n)));
    return ratio(Math.max(...ms) - Math.min(...ms), w[19]);
  }),
);
chartDefinitions.drawdown = single(
  '回撤%',
  (bars) =>
    bars.map((b, i) => {
      if (i < 59) return null;
      const peak = Math.max(...bars.slice(i - 59, i + 1).map((x) => x.high));
      return ratio(b.close - peak, peak);
    }),
  'area',
);

export interface ContextRow {
  bar_close?: number;
  trade_date?: string;
  bar_index?: number;
  values: Record<string, number | null>;
  events?: Record<string, string | number | null>[];
  status?: string;
  limit_ready?: boolean;
  top_ready?: boolean;
}
const sourceGroups = [
  'breadth',
  'relative',
  'flow',
  'flow',
  'valuation',
  'flow',
  'flow',
  'valuation',
  'chips',
  'chips',
  'margin',
  'events',
  'events',
];
export function contextGroups(ids: string[], board: boolean) {
  return [
    ...new Set([
      ...(board ? ['board'] : []),
      ...ids.map((id) => sourceGroups[paneKeys.indexOf(id) - 16]).filter(Boolean),
    ]),
  ];
}
export function externalSeries(id: string, rows: ContextRow[], period: number): CalculatedSeries[] {
  const raw = (k: string) => rows.map((r) => r.values?.[k] ?? null);
  const values = (k: string) => raw(k).map((v) => v ?? NaN);
  const points = (label: string, k: string, i = 0) => line(label, lineColors[i], raw(k));
  const pct = (label: string, k: string, i = 0) =>
    line(
      label,
      lineColors[i],
      rolling(values(k), 120, (w) =>
        w.every(Number.isFinite) ? (100 * w.filter((v) => v <= w[119]).length) / 120 : null,
      ),
    );
  const paired = (label: string, a: string, b: string) => [
    line(
      label,
      blue,
      rows.map(({ values: v }) => (v?.[a] != null && v[b] != null ? ratio(v[a] - v[b], v[a] + v[b]) : null)),
    ),
  ];
  switch (id) {
    case 'breadth':
      return [5, 20, 60].map((n, i) => points(n + '日%', 'ma' + n, i));
    case 'relative':
      return [points('沪深300差', 'relative'), points('行业差', 'industry', 1)];
    case 'flow':
      return ['elg', 'lg', 'md', 'sm'].map((k, i) =>
        line(
          ['超大', '大', '中', '小'][i],
          lineColors[i],
          rolling(values(k), period, (w) => (w.every(Number.isFinite) ? w.reduce((s, x) => s + x, 0) : null)),
        ),
      );
    case 'pressure':
      return paired('强度%', 'buy', 'sell');
    case 'turnover':
      return [pct('换手分位%', 'turnover')];
    case 'valuation':
      return [pct('PE分位%', 'pe'), pct('PB分位%', 'pb', 1)];
    case 'resonance':
      return [
        points('个股%', 'net_amount_rate'),
        points('行业%', 'sector_rate', 1),
        points('市场%', 'market_rate', 2),
      ];
    case 'sentiment':
      return paired('涨跌差%', 'up', 'down');
    case 'chips':
      return [
        line(
          '集中度%',
          blue,
          rows.map(({ values: v }) =>
            v?.c85 != null && v.c15 != null && v.c50 ? ratio(v.c85 - v.c15, v.c50) : null,
          ),
        ),
      ];
    case 'winner':
      return [points('获利%', 'winner')];
    case 'margin':
      return [{ ...points('净买入', 'margin'), kind: 'histogram' }, points('余额', 'balance', 1)];
    case 'limit':
    case 'top': {
      const events = rows.map((r) => r.events?.filter((e) => e.kind === id) ?? []);
      return Array.from({ length: Math.max(1, ...events.map((x) => x.length)) }, (_, i) => ({
        ...line(
          (id === 'limit' ? '开板' : '净额') + (i ? i + 1 : ''),
          lineColors[i % 4],
          events.map((a) => {
            const v = a[i]?.[id === 'limit' ? 'open_times' : 'net_amount'];
            return typeof v === 'number' ? v : null;
          }),
        ),
        kind: 'histogram' as const,
      }));
    }
    default:
      return [];
  }
}

// Keep the initial recurrence origin when a user pans into older pages.
export function anchoredSeries(
  id: string,
  bars: readonly IndicatorBar[],
  origin?: number,
): IndicatorSeries[] {
  const definition = chartDefinitions[id];
  const offset = bars.findIndex((b) => b.bar_index === origin);
  if (offset <= 0 || !['obv', 'macd', 'kdj', 'rsi', 'atr', 'breakout'].includes(id))
    return calculateIndicator(definition, bars);
  const earlier = bars.slice(0, offset);
  const prefix = calculateIndicator(definition, earlier);
  return calculateIndicator(definition, bars.slice(offset)).map((series, j) => {
    const values = new Map(prefix[j].values);
    if (id === 'obv') {
      let total: Value = 0;
      for (let i = offset; i > 0; i--) {
        const { volume, close } = bars[i];
        const sign = Math.sign(close - bars[i - 1].close);
        if (sign) total = total == null || volume == null ? null : total - sign * volume;
        values.set(bars[i - 1].bar_index, total);
      }
    }
    series.values.forEach((v, k) => values.set(k, v));
    return { ...series, values };
  });
}
