import { apiClient } from './client';
import type { Page } from '@/types';

export interface Security {
  id: number;
  stock_code: string;
  stock_name: string;
  exchange: string;
  industry: string;
  listing_date: string;
  status: string;
}

export interface DataVersion {
  version: string;
  description: string;
  created_at: number;
}

export interface MarketBar {
  pre_close?:number|null;
  stock_code: string;
  trade_date: string;
  period?: string;
  open: number;
  open_price?: number;
  high: number;
  high_price?: number;
  low: number;
  low_price?: number;
  close: number;
  close_price?: number;
  volume: number;
  amount: number;
  adjustment: string;
}

export interface TradingCalendarDay {
  trade_date?: string;
  tradeDate?: string;
  is_open?: boolean;
  isOpen?: boolean;
}

// Market Data Service, mounted under /api/v1/markets by the gateway.
export const marketApi = {
  securitiesPage: async (params: { page: number; page_size: number; keyword?: string }, signal: AbortSignal) => {
    const { data } = await apiClient.get<{ items: Security[]; total: number; page: number; page_size: number }>(
      '/markets/securities', { params, signal },
    );
    if (data.page !== params.page || data.page_size !== params.page_size || !Number.isSafeInteger(data.total) ||
        data.total < 0 || !Array.isArray(data.items)) throw new Error('股票分页服务不可用');
    return data;
  },
  listSecurities: (params?: { limit?: number; cursor?: string; keyword?: string; exchange?: string; market?: string; asset_type?: string }) =>
    apiClient.get<Page<Security>>('/markets/securities', { params }).then((response) => ({
      ...response.data, cursor: (response as typeof response & { meta?: Page<Security>['cursor'] }).meta ?? response.data.cursor,
    })),
  getSecurity: (code: string) =>
    apiClient.get<{ security: Security }>(`/markets/securities/${encodeURIComponent(code)}`).then((r) => r.data.security),
  getBars: (params: {
    stock_code: string;
    start_date?: string;
    end_date?: string;
    period?: string;
    adjustment?: string;
    limit?: number;
  }) =>
    apiClient.get<Page<MarketBar>>('/markets/bars', { params }).then((r) => r.data),
  listExchanges: () =>
    apiClient.get<{ items: string[] }>('/markets/exchanges').then((r) => r.data.items ?? []),
  listIndustries: () =>
    apiClient.get<{ items: string[] }>('/markets/industries').then((r) => r.data.items ?? []),
  listVersions: () =>
    apiClient.get<{ items: DataVersion[] }>('/markets/versions').then((r) => r.data.items ?? []),
  getCalendar: (params: { start_date: string; end_date: string }) =>
    apiClient.get<{ items: TradingCalendarDay[] }>('/markets/calendar', { params }).then((r) => r.data.items ?? []),
};
