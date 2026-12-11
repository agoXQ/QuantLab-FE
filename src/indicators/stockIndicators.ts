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
  kind: 'line' | 'histogram' | 'volume';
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
  return values.map((_, i) => i + 1 < period ? null : mean(values.slice(i + 1 - period, i + 1)));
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
    line('上轨', blue, middle.map((value, i) => value == null ? null : value + width[i]!)),
    line('下轨', purple, middle.map((value, i) => value == null ? null : value - width[i]!)),
  ];
}

function macd(bars: readonly IndicatorBar[], fast: number, slow: number, signal: number): CalculatedSeries[] {
  const closes = closePrices(bars);
  const fastAverage = exponentialAverage(closes, fast);
  const slowAverage = exponentialAverage(closes, slow);
  const dif = slowAverage.map((value, i) => value == null || fastAverage[i] == null ? null : fastAverage[i]! - value);
  const dea = exponentialAverage(dif, signal);
  return [
    { label: 'MACD', color: green, kind: 'histogram', values: dea.map((value, i) => value == null ? null : 2 * (dif[i]! - value)) },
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
    const rsv = high === low ? 50 : 100 * (bar.close - low) / (high - low);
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
    return loss === 0 ? (gain === 0 ? 50 : 100) : 100 * gain / (gain + loss);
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
      return periods.map((period, index) => line(`${label}${period}`, lineColors[index], calculate(closes, period)));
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

export const secondaryIndicators = {
  volume: {
    label: '成交量',
    title: '成交量',
    calculate: (bars) => [{
      label: '成交量', kind: 'volume', color: blue, values: bars.map((bar) => bar.volume ?? null),
    }],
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
    return high === low ? 0 : 100 * (high - bar.close) / (high - low);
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

export function calculateIndicator(definition: IndicatorDefinition, bars: readonly IndicatorBar[]): IndicatorSeries[] {
  return definition.calculate(bars).map(({ values, ...series }) => ({
    ...series,
    values: new Map(bars.map((bar, index) => [bar.bar_index, values[index]])),
  }));
}
