import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { marketApi, type MarketBar } from '@/api/market';
import {
  marketDashboardApi, type HistoryPoint, type SeriesSelection, type StockAdjustment, type StockPeriod,
} from '@/api/marketDashboard';
import {
  availableThrough, matchesStock, parseSeries, prependPage, restoreView, SeriesConflict, toQuoteBar,
  validDay, viewAnchor, type DateRange, type QuoteBar, type QuoteSeries, type View,
} from './stockSeries';

export type { QuoteBar } from './stockSeries';

const daySize = 240;
const initial: SeriesSelection = { period: 'day', adjustment: 'none' };
const noBars: QuoteBar[] = [];
const numberOrNull = (v?: number | null) => v != null && Number.isFinite(v) ? v : null;

function rawBars(rows: (MarketBar | HistoryPoint)[], code: string, end: string) {
  const bars: QuoteBar[] = [];
  for (const r of rows) {
    const day = r.trade_date;
    if (!matchesStock(code, 'stock_code' in r ? r.stock_code : r.code) ||
        !validDay(day) || day > end || (bars.length && day <= bars[bars.length - 1].trade_date)) {
      throw new SeriesConflict();
    }
    const legacy = 'stock_code' in r ? r : undefined;
    const open = r.open ?? legacy?.open_price, close = r.close ?? legacy?.close_price;
    const high = r.high ?? legacy?.high_price, low = r.low ?? legacy?.low_price;
    if (open == null || high == null || low == null || close == null ||
        ![open, high, low, close].every(x => Number.isFinite(x) && x > 0)) throw new SeriesConflict();
    const pre = numberOrNull(r.pre_close);
    bars.push(toQuoteBar({
      period_start: day, first_date: day, trade_date: day, completion: 'closed',
      open, high, low, close, raw_close: close, pre_close: pre,
      volume: numberOrNull(r.volume), amount: numberOrNull(r.amount),
      pct_chg: numberOrNull('pct_chg' in r ? r.pct_chg : undefined) ??
        (pre && pre > 0 ? (close - pre) / pre * 100 : null),
      amplitude: pre && pre > 0 ? (high - low) / pre * 100 : null,
    }));
  }
  return bars;
}

// Only the first unadjusted daily page may select between the two legacy sources.
// Once chosen, subsequent pages must agree on the source and the optional revision.
async function rawPage(code: string, end: string, signal: AbortSignal, previous?: QuoteSeries) {
  const through = previous?.before ?? end;
  const page = (bars: QuoteBar[], source: QuoteSeries['source'], version?: string) => {
    const before = bars.length === daySize
      ? new Date(Date.parse(bars[0].trade_date) - 86400_000).toISOString().slice(0, 10)
      : undefined;
    return prependPage({ ...initial, source, version, code, bars, effectiveTo: end, before }, previous);
  };
  let staged: QuoteSeries | undefined;
  if (previous?.source !== 'existing') {
    try {
      const data = await marketDashboardApi.history(code, through, daySize, false, true, signal);
      if (!data.chart_ready) throw new Error('行情暂不可用');
      if (data.instrument && !matchesStock(code, data.instrument.code)) throw new SeriesConflict();
      staged = page(rawBars(data.items, code, through), 'daoshare', data.version);
      if (previous || staged.bars.length >= 60) return staged;
    } catch (error) {
      if (previous || signal.aborted || error instanceof SeriesConflict) throw error;
    }
  }
  signal.throwIfAborted();
  try {
    const data = await marketApi.getBars({
      stock_code: code, end_date: through, period: 'day', adjustment: 'none', limit: daySize,
    }, signal);
    const fallback = page(rawBars(data.items, code, through), 'existing');
    if (!staged || fallback.bars.length > staged.bars.length) return fallback;
  } catch (error) {
    if (!staged?.bars.length || signal.aborted || error instanceof SeriesConflict) throw error;
  }
  return staged;
}

async function readSeries(code: string, to: string | undefined, target: SeriesSelection,
                          signal: AbortSignal, previous?: QuoteSeries) {
  const upper = previous?.effectiveTo ?? availableThrough(to);
  if (target.period === 'day' && target.adjustment === 'none') return rawPage(code, upper, signal, previous);
  const cursor = previous ? {
    before: previous.before!, version: previous.version!, effective_to: previous.effectiveTo, anchor_date: previous.anchor!,
  } : {};
  const result = await marketDashboardApi.series(code, { ...target, to, limit: 60, ...cursor }, signal);
  return parseSeries(result, code, target, upper, previous);
}

function failure(error: unknown) {
  if (error instanceof SeriesConflict) return error.message;
  if (error instanceof ApiError) {
    if (error.status === 409) return new SeriesConflict().message;
    if (error.reason === 'FACTOR_UNAVAILABLE' || error.reason === 'SERIES_GAP') {
      const date = error.message?.match(/\d{4}-\d\d-\d\d/)?.[0];
      return (date ? date + ' ' : '') + (error.reason === 'FACTOR_UNAVAILABLE'
        ? '复权因子不可用，可重试或改选不复权' : '行情覆盖不完整，请重试');
    }
    if (error.status === 401 || error.status === 403) return '无权查看该行情';
    if (error.status === 404) return '未找到该股票的行情资料';
    if (error.status === 429) return '行情查询受限，请稍后重试';
    if (error.status === 504) return '行情查询超时，请重试';
  }
  return '行情加载失败，请重试';
}

interface PageRequest {
  target: SeriesSelection;
  previous?: QuoteSeries;
  force?: boolean;
  // The anchor is frozen while this request walks toward a historical window.
  anchor?: string;
}

interface State extends View {
  scope: string;
  target: SeriesSelection;
  committed?: QuoteSeries;
  pending?: PageRequest;
  error?: string;
  earlierError?: string;
  empty?: boolean;
  revision: number;
}

function start(scope: string, target: SeriesSelection): State {
  return { scope, target, pending: { target }, revision: 0 };
}

export function useStockQuote(code: string, asOfDate?: string | null, identity?: string | number) {
  const requestedDate = validDay(asOfDate) ? asOfDate : undefined;
  const scope = JSON.stringify([identity, code, requestedDate]);
  const client = useQueryClient();
  const [state, set] = useState(() => start(scope, initial));
  // Drop old content before this render can paint, even if the transport ignores abort.
  if (state.scope !== scope) set(start(scope, state.target));
  const selected = useQuery({
    queryKey: ['market-security', identity, code],
    queryFn: async ({ signal }) => {
      const security = await marketApi.getSecurity(code, signal);
      if (!matchesStock(code, security.stock_code)) throw new SeriesConflict();
      return security;
    },
    retry: (count, error) => count === 0 && !(error instanceof ApiError && error.status === 404),
    staleTime: 300_000,
  });
  const quote = useQuery({
    queryKey: ['market-dashboard-quote', identity, code, requestedDate],
    queryFn: ({ signal }) => marketDashboardApi.quote(code, requestedDate, signal),
    staleTime: 60_000, retry: false,
  });
  const snapshot = quote.data?.items[0];
  const snapshotDate = quote.data?.date;
  const liveQuote = snapshot && matchesStock(code, snapshot.code) && validDay(snapshotDate) &&
    (!requestedDate || requestedDate >= snapshotDate) ? snapshot : undefined;
  const stock = selected.data ? {
    ...selected.data,
    stock_name: selected.data.stock_name && selected.data.stock_name !== selected.data.stock_code
      ? selected.data.stock_name : liveQuote?.name ?? selected.data.stock_name,
  } : liveQuote ? { stock_code: code, stock_name: liveQuote.name, exchange: '', industry: '' } : undefined;
  const { pending, committed, target, visibleDates, crosshairDate } = state;

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { previous, anchor } = pending;
    const queryKey = ['stock-quote-series', scope, pending.target, availableThrough(requestedDate)];
    let loadingFirst = false;
    async function run(request: PageRequest) {
      // StrictMode can unmount a subscription immediately after installing it.
      await Promise.resolve();
      if (signal.aborted) return;
      // Only cache complete first pages. A continuation is checked against its caller's
      // exact snapshot, and a manual refresh must bypass even a recently cached page.
      loadingFirst = !previous;
      let next = previous
        ? await readSeries(code, requestedDate, request.target, signal, previous)
        : await client.fetchQuery({
          queryKey,
          queryFn: ({ signal }) => readSeries(code, requestedDate, request.target, signal),
          staleTime: request.force ? 0 : 60_000, retry: false,
        });
      loadingFirst = false;
      while (!signal.aborted && anchor && next.before && next.bars[0]?.period_start > anchor) {
        next = await readSeries(code, requestedDate, request.target, signal, next);
      }
      if (signal.aborted) return;
      set(s => {
        if (s.pending !== request) return s;
        if (!next.bars.length) return { ...s, pending: undefined, empty: true, error: '该区间暂无行情数据' };
        const view = previous ? {} : restoreView(s.committed?.bars ?? noBars, next.bars, s);
        return {
          ...s, ...view, committed: next, pending: undefined,
          revision: s.revision + (previous ? 0 : 1),
        };
      });
    }
    run(pending).catch(error => {
      if (signal.aborted) return;
      const message = failure(error);
      set(s => s.pending !== pending ? s : {
        ...s, pending: undefined, error: previous ? undefined : message, earlierError: previous ? message : undefined,
      });
    });
    return () => {
      controller.abort();
      if (loadingFirst) void client.cancelQueries({ queryKey, exact: true });
    };
  }, [pending, code, requestedDate, scope, client]);

  const changeSeries = useCallback((period: StockPeriod, adjustment: StockAdjustment, force = false) => {
    const target = { period, adjustment };
    set(s => ({ ...s, target, pending: { target, force, anchor: viewAnchor(s) }, error: undefined, empty: false, earlierError: undefined }));
  }, []);
  const reload = useCallback(() => changeSeries(target.period, target.adjustment, true), [target, changeSeries]);
  const loadEarlier = useCallback(() => {
    set(s => {
      const page = s.committed;
      if (!page?.before || s.pending || s.error) return s;
      return { ...s, pending: { previous: page, target: s.target }, earlierError: undefined };
    });
  }, []);
  const reportRange = useCallback((next: DateRange) => {
    set(s => s.scope !== scope || (s.visibleDates?.from === next.from && s.visibleDates.to === next.to)
      ? s : { ...s, visibleDates: next });
  }, [scope]);
  const setCrosshairDate = useCallback((date?: string) => {
    set(s => s.scope !== scope || date === s.crosshairDate ? s : { ...s, crosshairDate: date });
  }, [scope]);
  const resetView = useCallback(() => {
    set(s => ({ ...s, crosshairDate: undefined, visibleDates: undefined, revision: s.revision + 1 }));
  }, []);

  const displayed = committed?.bars ?? noBars;
  const latest = displayed.at(-1);
  const viewed = displayed.find(b => b.trade_date === (crosshairDate ?? visibleDates?.to)) ?? latest;
  const isDaoShare = committed?.source === 'daoshare';
  const newerQuoteDate = liveQuote && latest && snapshotDate && snapshotDate > latest.trade_date ? snapshotDate : undefined;
  const { period, adjustment } = committed ?? target;
  const detailQuote = isDaoShare && period === 'day' && viewed && viewed.trade_date === snapshotDate &&
    viewed.raw_close === liveQuote?.close ? liveQuote : undefined;
  return {
    selected, quote, stock, requestedDate, liveQuote, displayed, latest, viewed, newerQuoteDate,
    isDaoShare, detailQuote, version: committed?.version, effectiveTo: committed?.effectiveTo,
    period, adjustment, requested: target, changeSeries, loading: !!pending && !pending.previous,
    error: state.error, empty: !!state.empty, retry: reload, reload, hasMore: !!committed?.before,
    loadingEarlier: !!pending?.previous, earlierError: state.earlierError, loadEarlier,
    visibleDates, reportRange, crosshairDate, setCrosshairDate, resetView, viewKey: scope + ':' + state.revision,
  };
}
