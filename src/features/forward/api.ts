import { apiClient } from '@/api/client';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { useTokenStore } from '@/store/auth';
export type Page<T> = { items: T[]; next_cursor?: string };
export type Position = {
  halted?: boolean;
  code: string;
  qty: number;
  price: string;
  cost: string;
  value: string;
  pnl: string;
};
export type Account = {
  filter_mode?: string;
  filter_start?: string;
  account_id: string;
  title: string;
  version_id: string;
  version_no: string;
  first_close: string;
  status: string;
  mode: string;
  capital: string;
  cash: string;
  daily_pnl: string;
  return_rate: string;
  equity: string;
  max_drawdown: string;
  positions: Position[];
  last_outcome?: string;
  stale: boolean;
  as_of?: string;
  blocked_reason?: string;
  checked_at?: string;
};
export type Order = {
  code: string;
  qty: number;
  status: string;
  side: string;
  planned_at: string;
  reason: string;
  fills: { price: string; qty: number; fee: string; filled_at: string; booked_at?: string }[];
};
export type Day = {
  date: string;
  nav: string;
  return_rate: string;
  daily_pnl: string;
  equity: string;
  benchmark_nav?: string;
};
export type Season = {
  season_id: string;
  title: string;
  capital: string;
  rules: string;
  start_date: string;
  end_date: string;
  status: string;
};
export type Entry = {
  entry_id: string;
  rank?: number;
  nickname: string;
  display_name: string;
  return_rate: string;
  max_drawdown: string;
  status: string;
  curve: Day[];
};
export type Preview = {
  filter_mode?: string;
  filter_start?: string;
  first_close: string;
  version_no: string;
  digest: string;
  earliest_open: string;
  rules: string;
};
export const send = async <T>(path: string, body: object, key?: string) =>
  (await apiClient.post<T>('/forward/' + path, body, { headers: key ? { 'Idempotency-Key': key } : {} }))
    .data;
export const token = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
export function useData<T>(path: string, enabled = true, live = false) {
  const id = useTokenStore((s) => s.userId);
  return useQuery({
    queryKey: ['forward', id, path],
    queryFn: async ({ signal }) => (await apiClient.get<T>('/forward/' + path, { signal })).data,
    enabled,
    refetchInterval: live ? 30000 : false,
    retry: false,
  });
}
export function useHistory<T>(path: string, active: boolean) {
  const id = useTokenStore((s) => s.userId);
  return useInfiniteQuery({
    queryKey: ['forward', id, path],
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) =>
      (await apiClient.get<Page<T>>('/forward/' + path, { params: { cursor: pageParam }, signal })).data,
    getNextPageParam: (p) => p.next_cursor || undefined,
    refetchInterval: active ? 30000 : false,
    retry: false,
  });
}
