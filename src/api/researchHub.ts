import { newest, matchingReport } from '@/features/research/strategyReview';
import { apiClient } from './client';
import type { BacktestJob, PortfolioItem } from '@/types';
export type Summary = {
  strategy_id?: number;
  job_id: number;
  version_id: number;
  status: string;
  has_report?: boolean;
  total_return?: number;
  max_drawdown?: number;
  sharpe_ratio?: number;
  spark?: number[];
};
export type Asset = {
  id: number;
  kind: 'strategy' | 'portfolio';
  name: string;
  published: boolean;
  version_id: number;
  version: string;
  updated_at: number;
  members?: PortfolioItem[];
  summary?: Summary;
};
export type Member = { strategy_id: number; version_id: number; weight_units: number };
export type Plan = {
  portfolio_id: number;
  version: number;
  name: string;
  members: Member[];
  rebalance: string;
  drawdown_units: number;
};
export type RunPage = {
  items: BacktestJob[];
  summaries?: Summary[];
  labels?: Record<number, { title: string; version_no: string }>;
  next_cursor?: string;
};
export const research = {
  assets: (params: {
    scope: string;
    kind: string;
    q: string;
    sort?: string;
    cursor?: string;
    limit?: number;
  }) =>
    apiClient
      .get<{
        items: Asset[];
        warnings: string[];
        next_cursor: string;
        total: number;
      }>('/research/assets', { params })
      .then((r) => r.data),
  deleteAsset: (asset: Asset) =>
    apiClient.delete((asset.kind === 'portfolio' ? '/portfolios/' : '/strategies/') + asset.id),
  hideRun: (id: number) => apiClient.post('/backtests/' + id + '/hide'),
  runs: (cursor: string) =>
    apiClient
      .get<RunPage>('/backtests', {
        params: { visible_only: 1, summary: 1, limit: 20, cursor: cursor || undefined },
      })
      .then((r) => r.data),
  version: (id: number, v: number) =>
    apiClient.get<Plan>('/portfolios/' + id + '/versions/' + v).then((r) => r.data),
  save: (data: Omit<Plan, 'version'> & { request_id: string; expected_version: number }) =>
    apiClient
      .post<{ portfolio_id: number; version: number }>('/portfolios/versions', data)
      .then((r) => r.data),
  publish: (id: number, v: number) => apiClient.post('/portfolios/' + id + '/publish?version=' + v),
};

export async function strategyRuns(
  sid: number,
  vid: number | undefined,
  limit: number,
  signal: AbortSignal,
  cursor?: string,
) {
  const { data } = await apiClient.get<RunPage>('/backtests', {
    signal,
    params: { strategy_id: sid, version_id: vid, visible_only: 1, summary: 1, limit, cursor },
  });
  return data;
}

export async function historicalSummary(uid: number, sid: number, vid: number, signal: AbortSignal) {
  let best: BacktestJob | undefined, result: Summary | undefined, cursor: string | undefined;
  const visited = new Set<string>();
  do {
    const data = await strategyRuns(sid, vid, 20, signal, cursor);
    for (const job of data.items) {
      if (job.strategy_id !== sid || job.version_id !== vid || job.user_id !== uid)
        throw Error('回测版本不匹配');
      if (newest(best, job) === job) {
        best = job;
        const report = matchingReport(job, data.summaries);
        if (!report && data.summaries?.some((item) => item.job_id === job.id && item.has_report))
          throw Error('回测版本不匹配');
        result = report ?? { job_id: job.id, version_id: vid, strategy_id: sid, status: job.status };
      }
    }
    cursor = data.next_cursor;
    if (cursor && visited.has(cursor)) throw Error('回测游标异常');
    if (cursor) visited.add(cursor);
  } while (cursor);
  return result ?? null;
}
