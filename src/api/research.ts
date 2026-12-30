import { apiClient } from './client';

export interface WatchStock {
  stock_code: string;
  stock_name: string;
  exchange: string;
  industry: string;
  added_at?: string | null;
}
export interface WatchPosition extends WatchStock {
  basis_date: string | null;
  basis_price: number | null;
  return_date: string | null;
  return_pct: number | null;
  max_return_pct?: number | null;
  min_return_pct?: number | null;
  observed_sessions?: number | null;
  horizon_return_pct?: number | null;
  status: 'ready' | 'pending' | 'unknown' | 'unavailable';
}
export interface SignalBatch {
  id: number;
  version_id: number;
  trade_date: string;
  saved_at: string;
  item_count: number;
  universe_size: number;
  data_version: string;
}
export interface SignalSummary {
  horizon: number;
  samples: number;
  evaluated: number;
  positive: number;
  pending: number;
  unavailable: number;
  average: number | null;
  median: number | null;
}
export interface SignalObservation {
  stock_code: string;
  stock_name: string;
  rank: number;
  score: number | null;
  horizon: number;
  entry_date: string | null;
  end_date: string | null;
  status: 'ready' | 'pending' | 'unavailable';
  return_pct: number | null;
}
export interface SignalSave {
  version_id: number;
  trade_date: string;
  formula_hash: string;
  data_version: string;
  universe_size: number;
  universe_filter: object;
  items: (WatchStock & { rank: number; score?: number })[];
}

export const researchApi = {
  watchlist: (date?: string, horizon = 10, signal?: AbortSignal) =>
    apiClient.get<{ date: string | null; items: WatchPosition[] }>('/watchlist', {
      params: { date, horizon }, signal,
    }).then((r) => r.data),
  addWatchStocks: (items: WatchStock[], importLocal = false, signal?: AbortSignal) => apiClient.post<{ added: number; unchanged: number }>(
    '/watchlist/items', { items, import_local: importLocal }, { signal },
  ).then((r) => r.data),
  removeWatchStock: (code: string, signal?: AbortSignal) => apiClient.delete(`/watchlist/items/${encodeURIComponent(code)}`, { signal }),
  saveSignals: (strategy: number, data: SignalSave) => apiClient.post<{ batch_id: number; created: boolean }>(
    `/strategies/${strategy}/signals`, data,
  ).then((r) => r.data),
  signalBatches: (strategy: number, version?: number) => apiClient.get<{ items: SignalBatch[] }>(
    `/strategies/${strategy}/signals`, { params: { version_id: version } },
  ).then((r) => r.data),
  signalResults: (strategy: number, version?: number, batch?: number) => apiClient.get<{
    as_of: string | null;
    batch_count: number;
    summary: SignalSummary[];
    items: SignalObservation[];
  }>(`/strategies/${strategy}/signals/results`, { params: { version_id: version, batch_id: batch } }).then((r) => r.data),
};
