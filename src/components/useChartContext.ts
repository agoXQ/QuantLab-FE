import { useEffect, useState, useRef } from 'react';
import { apiClient, ApiError } from '@/api/client';
import type { ContextRow } from '@/indicators/stockIndicators';
import type { KLineBar } from '@/types';

type WindowResult = { version: string; rows: ContextRow[]; next?: string };
type Cached = { key: string; rows: Map<number, ContextRow>; failed?: boolean };
const empty = new Map<number, ContextRow>();
export function useChartContext(
  bars: KLineBar[],
  groups: string,
  code?: string,
  session?: string,
  historyVersion?: string,
  reloadHistory?: () => void,
) {
  const reloadRef = useRef(reloadHistory);
  reloadRef.current = reloadHistory;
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
          throw Error('数据版本已变化');
        version = data.version;
        for (const row of data.rows) {
          const i = session ? row.bar_index : Number(row.trade_date?.replaceAll('-', ''));
          if (
            i != null &&
            Number.isFinite(i) &&
            (!code || row.bar_close == null || slice.find((b) => b.bar_index === i)?.close === row.bar_close)
          )
            rows.set(i, { ...row, values: row.values ?? {} });
        }
      }
      if (!controller.signal.aborted) set({ key, rows });
    }
    read().catch(async (error) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 409) reloadRef.current?.();
      if (!controller.signal.aborted) set({ key, rows: empty, failed: true });
    });
    return () => controller.abort();
  }, [bars, key, session, code, groups, historyVersion]);
  return {
    rows: result?.key === key ? result.rows : empty,
    failed: result?.key === key && result.failed,
    reload: () => refresh((n) => n + 1),
  };
}
