import { useEffect, useState } from 'react';
import { apiClient, ApiError } from '@/api/client';
import type { ContextRow } from '@/indicators/stockIndicators';
import type { KLineBar } from '@/types';

type WindowResult = { version: string; rows: ContextRow[]; next?: string };
type Cached = { key: string; rows: Map<number, ContextRow>; failure?: 'conflict' | 'timeout' | 'denied' | 'error' };
class ContextConflict extends Error {}
const empty = new Map<number, ContextRow>();
export function useChartContext(
  bars: (KLineBar & { raw_close?: number })[],
  groups: string,
  code?: string,
  session?: string,
  historyVersion?: string,
  quoteView = false,
) {
  const [result, set] = useState<Cached>();
  const [retry, refresh] = useState(0);
  const first = bars[0],
    last = bars.at(-1);
  const key = JSON.stringify([
    code,
    session,
    groups,
    historyVersion,
    first?.bar_index,
    last?.bar_index,
    last?.partial,
    retry,
  ]);
  useEffect(() => {
    if (!groups || !bars.length || (!code && !session)) return;
    const controller = new AbortController();
    const endpoint = session
      ? '/trainings/sessions/' + encodeURIComponent(session) + '/chart-context'
      : '/markets/quotes/' + encodeURIComponent(code!) + '/chart-context';
    async function read() {
      const rows = new Map<number, ContextRow>();
      let version = historyVersion;
      for (let end = bars.length; end > 0; end -= 250) {
        const slice = bars.slice(Math.max(0, end - 250), end);
        const a = slice[0],
          z = slice[slice.length - 1];
        const params = session
          ? { groups, from_bar: a.bar_index, to_bar: z.bar_index }
          : { groups, source: 'daoshare', start: a.trade_date, end: z.trade_date, version };
        const { data } = await apiClient.get<WindowResult>(endpoint, { params, signal: controller.signal });
        if (version && version !== data.version && !data.version.startsWith(version + '.'))
          throw new ContextConflict();
        version = data.version;
        for (const row of data.rows) {
          const i = session ? row.bar_index : Number(row.trade_date?.replaceAll('-', ''));
          const source = slice.find((b) => b.bar_index === i);
          if (
            i != null &&
            Number.isFinite(i) &&
            (!code || (source && (row.bar_close == null
              ? !quoteView
              : (source.raw_close ?? source.close) === row.bar_close)))
          )
            rows.set(i, { ...row, values: row.values ?? {} });
        }
      }
      if (!controller.signal.aborted) set({ key, rows });
    }
    read().catch((error) => {
      if (controller.signal.aborted) return;
      if (quoteView && (error instanceof ContextConflict || (error instanceof ApiError && error.status === 409))) {
        set({ key, rows: empty, failure: 'conflict' });
        return;
      }
      const api = error instanceof ApiError ? error : undefined;
      const timedOut =
        api?.status === 504 || api?.transportCode === 'ECONNABORTED' || api?.transportCode === 'ETIMEDOUT';
      const denied = api?.status === 401 || api?.status === 403;
      if (!controller.signal.aborted) {
        set({ key, rows: empty, failure: timedOut ? 'timeout' : denied ? 'denied' : 'error' });
      }
    });
    return () => controller.abort();
  }, [bars, key, session, code, groups, historyVersion, quoteView]);
  return {
    rows: result?.key === key ? result.rows : empty,
    failure: result?.key === key ? result.failure : undefined,
    loaded: result?.key === key && !result.failure,
    loading: Boolean(groups && bars.length && (code || session) && result?.key !== key),
    reload: () => refresh((n) => n + 1),
  };
}
