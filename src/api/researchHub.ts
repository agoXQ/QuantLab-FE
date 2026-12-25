import { apiClient } from './client';
import type { BacktestJob, PortfolioItem } from '@/types';
export type Summary = {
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
      .get<RunPage>('/backtests', { params: { visible_only: 1, summary: 1, limit: 20, cursor: cursor || undefined } })
      .then((r) => r.data),
  version: (id: number, v: number) =>
    apiClient.get<Plan>('/portfolios/' + id + '/versions/' + v).then((r) => r.data),
  save: (data: Omit<Plan, 'version'> & { request_id: string; expected_version: number }) =>
    apiClient
      .post<{ portfolio_id: number; version: number }>('/portfolios/versions', data)
      .then((r) => r.data),
  publish: (id: number, v: number) => apiClient.post('/portfolios/' + id + '/publish?version=' + v),
};
