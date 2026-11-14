import { apiClient } from './client';

export interface DashboardMetrics {
  active_strategies: number;
  today_backtests: number;
  community_creators: number;
}

export const dashboardApi = {
  metrics: () => apiClient.get<DashboardMetrics>('/dashboard/metrics').then((r) => r.data),
};
