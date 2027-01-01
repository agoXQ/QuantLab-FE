import type { BacktestJob, EquityPoint, PerformanceReport, Benchmark } from '@/types';
export type Mode = 'market' | 'cash' | 'off';
export type Move = { start: number; end: number; rate: number; delta: number; days: number };
type Point = EquityPoint & { total_asset: number };

function day(s: string) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
  const ms = Date.parse(s);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s ? ms / 86400000 : NaN;
}

// Convert decimal (including exponent notation) to common units before
// comparing ratios. Equal products keep the earliest end, then start.
function exactAmounts(points: Point[]) {
  let scale = 0;
  const parts = points.map((p) => {
    const [value, exp = '0'] = String(p.total_asset).split('e');
    const [whole, frac = ''] = value.split('.');
    const digits = frac.length - Number(exp);
    scale = Math.max(scale, digits);
    return { amount: BigInt(whole + frac), digits };
  });
  return parts.map((p) => p.amount * 10n ** BigInt(scale - p.digits));
}
export function analyze(job: BacktestJob, report: PerformanceReport) {
  const input = report?.equity_curve;
  const from = day(job.start_date),
    to = day(job.end_date);
  if (
    !Array.isArray(input) ||
    input.length < 2 ||
    report.job_id !== job.id ||
    !Number.isFinite(from) ||
    !Number.isFinite(to)
  )
    return;
  let prev = -Infinity;
  const days: number[] = [];
  for (const p of input) {
    const d = day(p?.trade_date);
    if (
      !(d > prev && d >= from && d <= to) ||
      !Number.isFinite(p.total_asset) ||
      p.total_asset === undefined ||
      p.total_asset < 0
    )
      return;
    prev = d;
    days.push(d);
  }
  const points = input as Point[];
  const amounts = exactAmounts(points);
  const value = (i: number) => points[i].total_asset;
  function change(start: number, end: number): Move {
    const delta = value(end) - value(start);
    return { start, end, rate: delta / value(start), delta, days: days[end] - days[start] };
  }
  let high = 0,
    low = 0,
    peak = -1,
    trough = -1;
  let rise: Move | undefined, fall: Move | undefined;
  for (let i = 0; i < points.length; i++) {
    const current = amounts[i];
    if (current > amounts[high]) high = i;
    if (current < amounts[low]) low = i;
    if (
      peak >= 0 &&
      current < amounts[peak] &&
      (!fall || current * amounts[fall.start] < amounts[fall.end] * amounts[peak])
    )
      fall = change(peak, i);
    if (
      trough >= 0 &&
      current > amounts[trough] &&
      (!rise || current * amounts[rise.start] > amounts[rise.end] * amounts[trough])
    )
      rise = change(trough, i);
    if (current > 0n) {
      if (peak < 0 || current > amounts[peak]) peak = i;
      if (trough < 0 || current < amounts[trough]) trough = i;
    }
  }
  const last = points.length - 1;
  const hasBase = peak >= 0 && points.slice(0, last).some((p) => p.total_asset > 0);
  const mismatch =
    hasBase &&
    (Math.abs(report.max_drawdown) * 100).toFixed(2) !== (Math.abs(fall?.rate ?? 0) * 100).toFixed(2);
  if (mismatch) fall = undefined;
  let recovered: number | undefined;
  if (fall) {
    for (let i = fall.end + 1; i <= last; i++) {
      if (amounts[i] >= amounts[fall.start]) {
        recovered = i;
        break;
      }
    }
  }
  return {
    points,
    last,
    high,
    low,
    rise,
    fall,
    mismatch,
    hasBase,
    recovered,
    recoveryDays: fall && recovered !== undefined ? days[recovered] - days[fall.end] : undefined,
    endDrawdown: value(high) > 0 ? (value(last) - value(high)) / value(high) : undefined,
    totalReturn: report.total_return,
  };
}
export type Trend = NonNullable<ReturnType<typeof analyze>>;
export const validCapital = (job: BacktestJob) =>
  Number.isFinite(job.initial_capital) && job.initial_capital > 0;
export const supported = (job: BacktestJob) => job.benchmark === '000300' || job.benchmark === '000300.SH';
export type Overlay = { values: (number | null)[]; notice?: string };
export function overlay(job: BacktestJob, trend: Trend, mode: Mode, data?: Benchmark): Overlay {
  const empty = (notice?: string) => ({ values: [], notice });
  if (mode === 'off') return empty();
  if (!validCapital(job)) return empty('缺少有效初始资金');
  if (mode === 'cash') return { values: trend.points.map(() => job.initial_capital) };
  if (!supported(job)) return empty('该任务未指定沪深300 基准');
  if (!data) return empty('暂无指数行情');
  if (data.status === 'invalid_capital') return empty('缺少有效初始资金');
  if (data.status === 'unsupported') return empty('该任务的基准暂不支持');
  if (data.initial_capital !== job.initial_capital || data.code !== '000300.SH')
    return empty('基准与任务不一致，请刷新');
  if (data.status === 'no_data') return empty('暂无指数行情');
  if (data.status !== 'ok' || !Array.isArray(data.points)) return empty('指数行情不可用');
  const prices = new Map<string, number>();
  let prev = -Infinity;
  for (const p of data.points) {
    const d = day(p?.trade_date);
    if (!(d > prev)) return empty('指数日期异常');
    prev = d;
    if (Number.isFinite(p.close) && p.close > 0) prices.set(p.trade_date, p.close);
  }
  const base = prices.get(trend.points[0].trade_date);
  if (!base) return empty('首日缺少指数收盘价，无法对齐');
  const values = trend.points.map((p) => {
    const close = prices.get(p.trade_date);
    if (!close) return null;
    const amount = job.initial_capital * (close / base);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  });
  return { values, notice: values.includes(null) ? '部分交易日缺少指数行情，缺口处断开' : undefined };
}
export function signed(v: number, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  const n = v.toFixed(digits);
  return Number(n) === 0 ? (0).toFixed(digits) : v > 0 ? '+' + n : n;
}
export function percent(rate?: number) {
  return rate != null && Number.isFinite(rate * 100) ? signed(rate * 100) + '%' : '—';
}
export function money(asset: number) {
  return (asset / 10000).toFixed(2) + ' 万';
}
