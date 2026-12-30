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
  pre_close?: number | null;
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

export type StockExchange = 'SSE' | 'SZSE' | 'BSE';

interface SecurityFilter {
  keyword?: string;
  exchange?: StockExchange;
  page_size: number;
}

interface SecurityLocate extends SecurityFilter {
  anchor_code: string;
  step: -1 | 0 | 1;
}

interface SecurityPage {
  applied_exchange?: string;
  page: number;
  page_size: number;
  total: number;
  items: Security[];
}

interface LocatedSecurities extends SecurityPage {
  location: {
    status: 'found' | 'missing' | 'boundary';
    anchor_position: number;
    position: number;
  };
}

function securityParams({ exchange, keyword, ...paging }: SecurityFilter) {
  return {
    ...paging,
    ...(keyword ? { keyword } : {}),
    ...(exchange === undefined ? {} : { exchange }),
  };
}

function validPage(data: SecurityPage, { page_size: size, exchange }: SecurityFilter) {
  const { items, page_size, total, page, applied_exchange } = data;
  const start = (page - 1) * size;
  return (
    page_size === size &&
    Number.isSafeInteger(page) &&
    page >= 1 &&
    Number.isSafeInteger(total) &&
    total >= 0 &&
    Array.isArray(items) &&
    items.length === Math.max(0, Math.min(size, total - start)) &&
    (exchange === undefined
      ? applied_exchange === undefined || applied_exchange === ''
      : applied_exchange === exchange && items.every((item) => item?.exchange === exchange)) &&
    items.every((item) => typeof item?.stock_code === 'string' && item.stock_code.trim()) &&
    new Set(items.map((item) => item.stock_code)).size === items.length
  );
}

function validLocation(data: LocatedSecurities, params: SecurityLocate) {
  if (!data?.location || !validPage(data, params)) return false;
  const { page, page_size, total, location, items } = data;
  const { status, anchor_position: anchor, position } = location;
  if (
    items.some(
      (item, i) => (item.stock_code === params.anchor_code) !== ((page - 1) * page_size + i + 1 === anchor),
    )
  )
    return false;
  if (status === 'missing') return page === 1 && anchor === 0 && position === 0;
  if (
    !Number.isSafeInteger(anchor) ||
    anchor < 1 ||
    anchor > total ||
    !Number.isSafeInteger(position) ||
    position < 1 ||
    position > total ||
    page !== Math.ceil(position / page_size)
  )
    return false;
  const target = anchor + params.step;
  return target < 1 || target > total
    ? status === 'boundary' && position === anchor
    : status === 'found' && position === target;
}

// Market Data Service, mounted under /api/v1/markets by the gateway.
export const marketApi = {
  locateSecurity: async (params: SecurityLocate, signal: AbortSignal) => {
    const { data } = await apiClient.get<LocatedSecurities>('/markets/securities', {
      params: securityParams(params),
      signal,
    });
    if (!validLocation(data, params)) throw new Error('股票定位服务不可用');
    return data;
  },
  securitiesPage: async (params: SecurityFilter & { page: number }, signal: AbortSignal) => {
    const { data } = await apiClient.get<SecurityPage>('/markets/securities', {
      params: securityParams(params),
      signal,
    });
    if (data?.page !== params.page || !validPage(data, params))
      throw new Error('股票分页服务不可用');
    return data;
  },
  listSecurities: (params?: {
    limit?: number;
    cursor?: string;
    keyword?: string;
    exchange?: string;
    market?: string;
    asset_type?: string;
  }) =>
    apiClient.get<Page<Security>>('/markets/securities', { params }).then((response) => ({
      ...response.data,
      cursor:
        (response as typeof response & { meta?: Page<Security>['cursor'] }).meta ?? response.data.cursor,
    })),
  getSecurity: (code: string, signal?: AbortSignal) =>
    apiClient
      .get<{ security: Security }>(`/markets/securities/${encodeURIComponent(code)}`, { signal })
      .then((r) => r.data.security),
  getBars: (
    params: {
      stock_code: string;
      start_date?: string;
      end_date?: string;
      period?: string;
      adjustment?: string;
      limit?: number;
    },
    signal?: AbortSignal,
  ) => apiClient.get<Page<MarketBar>>('/markets/bars', { params, signal }).then((r) => r.data),
  listExchanges: () =>
    apiClient.get<{ items: string[] }>('/markets/exchanges').then((r) => r.data.items ?? []),
  listIndustries: () =>
    apiClient.get<{ items: string[] }>('/markets/industries').then((r) => r.data.items ?? []),
  listVersions: () =>
    apiClient.get<{ items: DataVersion[] }>('/markets/versions').then((r) => r.data.items ?? []),
  getCalendar: (params: { start_date: string; end_date: string }) =>
    apiClient
      .get<{ items: TradingCalendarDay[] }>('/markets/calendar', { params })
      .then((r) => r.data.items ?? []),
};
