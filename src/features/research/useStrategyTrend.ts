import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backtestApi } from '@/api/backtest';
import { ApiError } from '@/api/client';
import type { BacktestJob } from '@/types';
import { analyze, overlay, validCapital, supported, type Mode } from './trendModel';
import { trendSource, type IndexedRuns } from './strategyReview';

export function useTrendSelection(
  scope: string,
  active: number | undefined,
  overview?: IndexedRuns,
  records?: IndexedRuns,
) {
  const [selection, set] = useState<{ scope: string; id?: number; restored?: boolean }>({ scope });
  const [mode, setMode] = useState<Mode>('market');
  const [manual, setManual] = useState<boolean>();
  const [wide, setWide] = useState(false);
  const locator = useRef<((id: number) => boolean) | null>(null);
  const ref = useRef<HTMLElement>(null);
  if (selection.scope !== scope) set({ scope });
  const chosen = selection.scope === scope ? selection.id : undefined;
  const source = active ? trendSource(overview, active, records, chosen) : undefined;
  const job = source?.job;
  const expanded = manual ?? wide;
  useLayoutEffect(() => {
    const container = ref.current?.closest('.strategy-detail');
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1000));
    observer.observe(container);
    return () => observer.disconnect();
  }, [job?.id]);
  useLayoutEffect(() => {
    if (chosen && expanded) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selection, expanded, chosen]);
  return {
    source,
    ref,
    expanded,
    mode,
    setMode,
    toggle: () => setManual(!expanded),
    pick: (id: number) => {
      set({ scope, id });
      setManual(true);
    },
    chosen,
    reset: () => set({ scope, restored: true }),
    restored: selection.scope === scope && selection.restored,
    locator,
  };
}

export function transient(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 0 || error.status >= 500 || error.status === 429 || error.status === 408)
  );
}
function denied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}
const options = {
  gcTime: 0,
  staleTime: Infinity,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
};
export function useTrendData(job: BacktestJob, mode: Mode, expanded: boolean) {
  const client = useQueryClient();
  const identity = useMemo(
    () => [job.user_id, job.strategy_id, job.version_id, job.id],
    [job.user_id, job.strategy_id, job.version_id, job.id],
  );
  const report = useQuery({
    ...options,
    queryKey: ['trend-report', ...identity],
    enabled: expanded,
    queryFn: ({ signal }) => backtestApi.getReport(job.id, signal),
  });
  const trend = useMemo(
    () => (report.data && !report.error ? analyze(job, report.data) : undefined),
    [job, report.data, report.error],
  );
  const enabled = !!trend && mode === 'market' && validCapital(job) && supported(job);
  const benchmark = useQuery({
    ...options,
    queryKey: ['trend-benchmark', ...identity, job.benchmark, job.initial_capital],
    enabled: expanded && enabled,
    queryFn: async ({ signal }) => {
      const result = await backtestApi.getBenchmark(job.id, signal);
      if (
        result?.job_id !== job.id ||
        result.strategy_id !== job.strategy_id ||
        result.version_id !== job.version_id
      )
        throw new ApiError(403, '任务身份不一致', 403);
      return result;
    },
  });
  // Disabling an observer alone leaves the in-flight transport running.
  useLayoutEffect(() => {
    if (!expanded) void client.cancelQueries({ queryKey: ['trend-report', ...identity] });
    if (!expanded || !enabled) void client.cancelQueries({ queryKey: ['trend-benchmark', ...identity] });
  }, [client, identity, expanded, enabled]);
  const series = useMemo(
    () => (trend ? overlay(job, trend, mode, benchmark.data) : undefined),
    [job, trend, mode, benchmark.data],
  );
  return {
    report,
    trend,
    benchmark,
    enabled,
    series,
    restricted: denied(report.error) || denied(benchmark.error),
  };
}
