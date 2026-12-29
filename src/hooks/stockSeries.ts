import type { KLineBar } from '@/types';
import type { SeriesSelection, StockSeries, StockSeriesPoint, StockPeriod } from '@/api/marketDashboard';

export type QuoteBar = KLineBar & Omit<StockSeriesPoint, 'volume' | 'amount'>;
export type DateRange = { from: string; to: string };
export interface QuoteSeries extends SeriesSelection {
  bars: QuoteBar[];
  code: string;
  source: 'daoshare' | 'existing';
  version?: string;
  effectiveTo: string;
  anchor?: string;
  before?: string;
}

export class SeriesConflict extends Error {
  constructor() { super('行情版本或区间不一致，请重新加载'); }
}

export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

// The Shanghai settlement boundary is 19:00 local, i.e. 11:00 UTC.
export function availableThrough(to?: string, now = Date.now()) {
  const published = new Date(now - 11 * 3600_000).toISOString().slice(0, 10);
  return to && to < published ? to : published;
}

export function matchesStock(code: string, symbol: string, full = false) {
  if (typeof symbol !== 'string') return false;
  if (!full && symbol === code.split('.')[0]) return true;
  if (!/^\d{6}\.(SH|SZ|BJ)$/.test(symbol)) return false;
  if (code.includes('.')) return symbol === code;
  const expected = /^6|^900/.test(code) ? 'SH' : /^[023]/.test(code) ? 'SZ' : 'BJ';
  return symbol === code + '.' + expected;
}

export function periodStart(date: string, period: StockPeriod) {
  if (period === 'month') return date.slice(0, 8) + '01';
  if (period === 'day') return date;
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function toQuoteBar(item: StockSeriesPoint): QuoteBar {
  return {
    bar_index: Number(item.trade_date.replaceAll('-', '')), tradable: true, partial: false,
    period_start: item.period_start, first_date: item.first_date, trade_date: item.trade_date,
    completion: item.completion, raw_close: item.raw_close, pre_close: item.pre_close,
    open: item.open, high: item.high, low: item.low, close: item.close, pct_chg: item.pct_chg,
    amplitude: item.amplitude, volume: item.volume ?? undefined, amount: item.amount ?? undefined,
  };
}

export function samePrices(a: QuoteBar, b: QuoteBar) {
  return (Object.keys(a) as (keyof QuoteBar)[]).every((field) => a[field] === b[field]);
}

export function prependPage(page: QuoteSeries, existing?: QuoteSeries): QuoteSeries {
  if (!existing) return page;
  if (existing.code !== page.code || existing.source !== page.source || existing.version !== page.version ||
      existing.effectiveTo !== page.effectiveTo || existing.anchor !== page.anchor ||
      existing.period !== page.period || existing.adjustment !== page.adjustment || !existing.before ||
      (page.before != null && page.before >= existing.before)) throw new SeriesConflict();
  const first = existing.bars[0];
  const older = page.bars.filter(bar => {
    if (bar.period_start < first.period_start) return true;
    if (!samePrices(first, bar)) throw new SeriesConflict();
    return false;
  });
  if (!older.length && page.before) throw new SeriesConflict();
  return { ...existing, bars: [...older, ...existing.bars], before: page.before };
}

export function parseSeries(data: StockSeries, code: string, target: SeriesSelection, upper: string,
                            existing?: QuoteSeries): QuoteSeries {
  const { items, effective_to: end, anchor_date: anchor, next_before: before } = data;
  if (!matchesStock(code, data.code, true) || data.source !== 'daoshare' ||
      data.period !== target.period || data.adjustment !== target.adjustment ||
      typeof data.version !== 'string' || !/^\d+$/.test(data.version) ||
      !validDay(end) || end > upper || !Array.isArray(items) || items.length > 240 ||
      (before !== null && (!validDay(before) || before !== items[0]?.period_start)) ||
      (!items.length && (anchor !== null || existing)) ||
      (items.length && (!validDay(anchor) || anchor > end || (!existing && anchor !== items.at(-1)?.trade_date)))) {
    throw new SeriesConflict();
  }
  const bars: QuoteBar[] = [];
  for (const point of items) {
    const { period_start: key, trade_date: day, first_date: first } = point;
    if (!validDay(day) || !validDay(first) || first > day || day > end ||
        key !== periodStart(day, target.period) || first < key ||
        !['open', 'closed', 'unknown'].includes(point.completion) ||
        ![point.open, point.high, point.low, point.close, point.raw_close].every(v => Number.isFinite(v) && v > 0) ||
        (target.adjustment === 'none' && point.raw_close !== point.close) ||
        ![point.volume, point.amount, point.pre_close, point.pct_chg, point.amplitude].every(v => v === null || Number.isFinite(v))) {
      throw new SeriesConflict();
    }
    const bar = toQuoteBar(point);
    const last = bars.at(-1);
    if (!last || last.period_start < key) bars.push(bar);
    else if (!samePrices(last, bar)) throw new SeriesConflict();
  }
  return prependPage({
    ...target, bars, code: data.code, source: data.source, version: data.version,
    effectiveTo: end, anchor: anchor ?? undefined, before: before ?? undefined,
  }, existing);
}

export interface View {
  visibleDates?: DateRange;
  crosshairDate?: string;
}

export function viewAnchor(view: View) {
  return view.crosshairDate ?? view.visibleDates?.to;
}

// Retain the bar count and the cursor's offset within the old window. Dates, never array
// indices, cross the boundary between two periods or two independently loaded snapshots.
export function restoreView(previous: QuoteBar[], next: QuoteBar[], view: View): View {
  const anchor = viewAnchor(view);
  if (!anchor || !next.length) return {};
  let index = next.length - 1;
  while (index > 0 && next[index].period_start > anchor) index--;
  const crosshairDate = view.crosshairDate ? next[index].trade_date : undefined;
  const range = view.visibleDates;
  if (!range) return { crosshairDate };
  const window = previous.filter(b => b.trade_date >= range.from && b.trade_date <= range.to);
  if (!window.length) return { crosshairDate };
  const offset = window.findIndex(b => b.trade_date === anchor);
  const count = Math.min(window.length, next.length);
  const start = Math.max(0, Math.min(index - (offset < 0 ? count - 1 : offset), next.length - count));
  return { crosshairDate, visibleDates: { from: next[start].trade_date, to: next[start + count - 1].trade_date } };
}
