import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { marketDashboardApi } from '@/api/marketDashboard';
import { mapMinutes, validateCalendar, type MinuteDay } from './stockMinutes';

export interface IntradayProps {
  code: string;
  mode: 'single' | 'five';
  date?: string;
  to?: string;
  identity?: string | number;
}

export interface DaySlot {
  date: string;
  data?: MinuteDay;
  status: string;
  retry?: boolean;
}

function reason(error: unknown, calendar = false) {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { status: '权限不足', stop: true };
    if (error.status === 429) {
      if (error.reason === 'CHART_BUDGET_EXHAUSTED') return { status: '额度耗尽', stop: true };
      const status = error.reason === 'CHART_RATE_LIMITED' ? '临时限流' : '查询受限';
      return { status, retry: true, stop: true };
    }
    if (!calendar && error.status === 404) return { status: '无资料' };
    if (error.status === 504 || ['ETIMEDOUT', 'ECONNABORTED'].includes(error.transportCode ?? '')) {
      return { status: '请求超时', retry: true };
    }
  }
  return { status: calendar ? '交易日历不可用' : '加载失败', retry: true };
}

export function useStockIntraday({ code, mode, date, to, identity }: IntradayProps) {
  const client = useQueryClient();
  const [slots, setSlots] = useState<DaySlot[]>([]);
  const [issue, setIssue] = useState<ReturnType<typeof reason>>();
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState<{ only?: string; now?: string }>({});
  const [clock, setClock] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const five = mode === 'five';
    let active: unknown[] | undefined;
    async function run() {
      await Promise.resolve();
      if (signal.aborted) return;
      let queue: string[];
      let now: string;
      if (attempt.only && attempt.now) {
        queue = [attempt.only];
        now = attempt.now;
      } else if (five) {
        const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
        const until = to && to > today ? today : to;
        const response = await marketDashboardApi.intradaySessions(code, until, signal);
        if (signal.aborted) return;
        const calendar = validateCalendar(response, code, until);
        now = calendar.server_time;
        setSlots(calendar.days.map(day => ({ date: day.date, status: day.suspended ? '停牌' : '等待中' })));
        queue = calendar.days.filter(day => !day.suspended).map(day => day.date).reverse();
      } else {
        if (!date) {
          setIssue({ status: '暂无可用交易日' });
          return;
        }
        // The legacy single-day endpoint serves settled sessions and has no calendar dependency.
        now = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19);
        setSlots([{ date, status: '等待中' }]);
        queue = [date];
      }
      setClock(now);
      for (const day of queue) {
        if (signal.aborted) return;
        setSlots(current => current.map(s => s.date === day ? { date: day, status: '加载中' } : s));
        active = ['market-stock-intraday', identity, code, day];
        try {
          const result = await client.fetchQuery({
            queryKey: active,
            queryFn: async ({ signal }) => {
              const data = await marketDashboardApi.intraday(code, day, signal);
              // Validate before putting a response in the shared single/five-day cache.
              mapMinutes(data, code, day, now);
              return data;
            },
            staleTime: 300_000, gcTime: 900_000, retry: false,
          });
          if (signal.aborted) return;
          const data = mapMinutes(result, code, day, now);
          const status = !data.points.length ? '无数据' : data.gap ? '有缺口' : '';
          setSlots(current => current.map(s => s.date === day ? { date: day, data, status } : s));
        } catch (error) {
          if (signal.aborted) return;
          const { status, retry, stop } = reason(error);
          setSlots(current => current.map(s => {
            if (s.date === day) return { date: day, status, retry };
            return stop && s.status === '等待中' ? { date: s.date, status: '未查·' + status } : s;
          }));
          if (stop) break;
        } finally {
          active = undefined;
        }
      }
    }
    run().catch(error => {
      if (!signal.aborted) setIssue(reason(error, five));
    }).finally(() => {
      if (!signal.aborted) setBusy(false);
    });
    return () => {
      controller.abort();
      if (active) void client.cancelQueries({ queryKey: active, exact: true });
    };
  }, [attempt, client, mode, code, date, to, identity]);

  function retry(only?: string) {
    if (busy) return;
    setBusy(true);
    setIssue(undefined);
    setAttempt({ only, now: clock });
  }
  return { slots, busy, issue, retry };
}
