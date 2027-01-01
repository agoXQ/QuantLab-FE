import { useState, useEffect } from 'react';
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
  settlement: Settlement | null;
  season_id?: string;
  season_title?: string;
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
  kind: 'monthly' | 'manual' | 'legacy';
  phase: 'registration' | 'active' | 'settling' | 'finished';
  deadline: string;
  can_register: boolean;
  close_reason?: string;
  created_by?: string;
  opened_at?: string;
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
    gcTime: path.startsWith('accounts/') ? 0 : undefined,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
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
    gcTime: 0,
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) =>
      (await apiClient.get<Page<T>>('/forward/' + path, { params: { cursor: pageParam }, signal })).data,
    getNextPageParam: (p) => p.next_cursor || undefined,
    refetchInterval: active ? 30000 : false,
    retry: false,
  });
}

export type Settlement = Pick<Day, 'date' | 'equity' | 'return_rate' | 'daily_pnl'> & {
  max_drawdown: string;
};
export type Group = 'tracking' | 'stopped';
export type AccountList = Page<Account> & {
  counts: Record<Group, number>;
  quota: { used: number; limit: number };
};
export type Schedule = Page<Season> & {
  server_time: string;
  schedule_state: 'ready' | 'disabled' | 'pending';
  missing_day?: string;
  problem?: string;
  checked_at?: string;
};

export function useAccounts(group: Group) {
  const owner = useTokenStore((s) => s.userId);
  return useInfiniteQuery({
    queryKey: ['forward', owner, 'list', group],
    initialPageParam: '',
    queryFn: async ({ signal, pageParam }) => {
      const { data } = await apiClient.get<AccountList>('/forward/accounts', {
        params: { group, cursor: pageParam || undefined },
        signal,
      });
      if (!data.counts || !data.quota) throw new Error('列表数据暂不可用');
      return data;
    },
    enabled: !!owner,
    refetchOnWindowFocus: true,
    getNextPageParam: (p) => p.next_cursor || undefined,
    retry: false,
    refetchInterval: 30000,
  });
}

export function useSchedule(enabled = true) {
  const query = useData<Schedule>('seasons', enabled, true);
  const [now, update] = useState(0);
  const { data, dataUpdatedAt, refetch } = query;
  useEffect(() => {
    if (!data || !enabled) return;
    const base = Date.parse(data.server_time);
    const target = Math.min(...data.items.filter((s) => s.can_register).map((s) => Date.parse(s.deadline)));
    if (!Number.isFinite(target - base)) return;
    const remaining = target - base - (Date.now() - dataUpdatedAt);
    if (remaining > 2147483647) return;
    const timeout = setTimeout(
      () => {
        update(Date.now());
        if (target > base) void refetch();
      },
      Math.max(0, remaining),
    );
    return () => clearTimeout(timeout);
  }, [data, dataUpdatedAt, refetch, enabled]);
  const clock = data
    ? Date.parse(data.server_time) + Math.max(0, Math.max(now, Date.now()) - dataUpdatedAt)
    : 0;
  const available = query.isError
    ? []
    : (data?.items ?? [])
        .filter((s) => s.can_register && s.phase === 'registration' && Date.parse(s.deadline) > clock)
        .sort(
          (a, b) =>
            a.start_date.localeCompare(b.start_date) ||
            a.season_id.localeCompare(b.season_id, 'en', { numeric: true }),
        );
  return { ...query, available };
}

export function useContestAdmin() {
  const owner = useTokenStore((s) => s.userId);
  const enabled = !!owner && import.meta.env.VITE_FORWARD_ENABLED === 'true';
  const query = useQuery({
    queryKey: ['forward', owner, 'admin'],
    enabled,
    queryFn: async ({ signal }) => (await apiClient.get<Schedule>('/forward/admin/seasons', { signal })).data,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (q.state.data ? 30000 : false),
  });
  return {
    query,
    allowed: enabled && !!query.data?.server_time && !query.error,
    pending: enabled && query.isPending,
  };
}
