import { apiClient, ApiError } from './client';
import type { Benchmark, BacktestJob, BacktestConfig, PerformanceReport, BacktestOrder, Trade, Position, BacktestExplanation, Page } from '@/types';

function requireReport(jobId: number, data: { report?: PerformanceReport | null; has_report?: boolean }) {
  const r = data.report;
  if (r && data.has_report !== false && r.job_id !== jobId) throw new ApiError(403, '报告任务不一致', 403);
  if (data.has_report === false || !r ||
      ![r.total_return, r.annual_return, r.max_drawdown, r.volatility, r.win_rate, r.sharpe_ratio].every(Number.isFinite)) {
    throw new Error('报告数据不可用');
  }
  return { ...r, max_drawdown: Math.abs(r.max_drawdown) };
}

export const backtestApi = {
  compare: (id: number, candidate: number, changes: string[]) =>
    apiClient.get<{level: 'full'|'conditional'|'incomparable'; reasons: string[]; changed: string[]; delta_pp?: number; remediation?: Record<string,string>}>(
      `/backtests/${id}/compare/${candidate}`, {params: new URLSearchParams(changes.map(key => ['change', key]))}
    ).then(r => r.data),
  create: (data: {
    require_plan_version?: number;
    decision_policy?: BacktestConfig["decision_policy"];
    strategy_id: number;
    version_id: number;
    start_date: string;
    end_date: string;
    execution_mode?: 'trading' | 'rebalance';
    rebalance_period?: 'daily' | 'weekly' | 'monthly';
  }) =>
    apiClient.post<{ job_id: number }>('/backtests', data).then((r) => r.data.job_id),
  get: (id: number) =>
    apiClient
      .get<{ job: BacktestJob; config: BacktestConfig }>(`/backtests/${id}`)
      .then((r) => ({ job: r.data.job, config: r.data.config })),
  cancel: (id: number) => apiClient.delete(`/backtests/${id}`).then((r) => r.data),
  retry: (id: number) => apiClient.post<{ job: BacktestJob }>(`/backtests/${id}/retry`).then((r) => r.data.job),
  getBenchmark: (id: number, signal: AbortSignal) =>
    apiClient.get<Benchmark>(`/backtests/${id}/benchmark`, { signal }).then((r) => r.data),
  getReport: (id: number, signal?: AbortSignal) =>
    apiClient.get<{ report: PerformanceReport | null; has_report?: boolean }>(`/backtests/${id}/report`, { signal }).then((r) => requireReport(id, r.data)),
  getOrders: (id: number, params?: { limit?: number; cursor?: string }) =>
    apiClient.get<Page<BacktestOrder>>(`/backtests/${id}/orders`, { params }).then((r) => ({
      ...r.data,
      cursor: (r as typeof r & { meta?: Page<BacktestOrder>['cursor'] }).meta ?? r.data.cursor,
    })),
  getTrades: (id: number, params?: { limit?: number; cursor?: string }) =>
    apiClient.get<Page<Trade>>(`/backtests/${id}/trades`, { params }).then((r) => r.data),
  getPositions: (id: number, params?: { trade_date?: string }) =>
    apiClient
      .get<{ positions?: Position[]; items?: Position[] }>(`/backtests/${id}/positions`, { params })
      .then((r) => r.data.positions ?? r.data.items ?? []),
  getExplanations: (id: number, params?: { limit?: number }) =>
    apiClient
      .get<{ items?: BacktestExplanation[] }>(`/backtests/${id}/explanations`, { params })
      .then((r) => r.data.items ?? []),
  list: (params?: { user_id?: number; strategy_id?: number; version_id?: number; limit?: number; cursor?: string }) =>
    apiClient.get<Page<BacktestJob>>('/backtests', { params }).then((r) => r.data),
};
