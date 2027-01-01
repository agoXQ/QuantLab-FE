import { useEffect, useState } from 'react';
import {
  useIsMutating,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { Button, Skeleton } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { stockPredictionApi as api, type DailyPoll, type PredictionDirection } from '@/api/marketDashboard';
import { asViewer } from '@/api/community';
import { useTokenStore } from '@/store/auth';
import { loginPath } from '@/utils/loginRedirect';
import { useStockQuote } from '@/hooks/useStockQuote';
import TrainingKLineChart from './TrainingKLineChart';
import './dailyVote.css';

type Viewer = number | null;
type Snapshot = DailyPoll['poll'] & { deadline: number };
const key = (viewer: Viewer, item: DailyPoll) => ['stock-poll', viewer, item.code, item.vote_date];
const batches = (viewer: Viewer) => ['prediction-batch', viewer];
const labels = { up: '看涨', down: '看跌' };

export function acceptPoll(client: QueryClient, viewer: Viewer, item: DailyPoll) {
  const { poll } = item;
  const { up_tenths: up, down_tenths: down, mine } = poll;
  const remaining = Date.parse(poll.closes_at) - Date.parse(poll.server_time);
  if (
    !Number.isFinite(remaining) ||
    !['open', 'closed'].includes(poll.state) ||
    (mine !== null && mine !== 'up' && mine !== 'down') ||
    !(
      (up === null && down === null && !mine) ||
      (up !== null &&
        down !== null &&
        Number.isInteger(up) &&
        Number.isInteger(down) &&
        up >= 0 &&
        down >= 0 &&
        up + down === 1000)
    )
  )
    throw new Error('投票数据不完整');
  if (viewer !== useTokenStore.getState().userId) return;
  client.setQueryData<Snapshot>(key(viewer, item), (old) => {
    if (old && ((old.mine && !mine) || Date.parse(old.server_time) > Date.parse(poll.server_time)))
      return old;
    return { ...poll, deadline: Date.now() + remaining };
  });
}

export function usePollPages(pages: number[][]) {
  const viewer = useTokenStore((s) => s.userId);
  const client = useQueryClient();
  const groups = pages.filter((ids) => ids.length);
  const queries = useQueries({
    queries: groups.map((ids) => ({
      queryKey: [...batches(viewer), ids],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const items = await asViewer(viewer, (s) => api.polls(ids, s), signal);
        signal.throwIfAborted();
        if (items.length !== ids.length || items.some((row, i) => row.content_id !== ids[i]))
          throw new Error('投票数据不完整');
        for (const item of items) if (item.available) acceptPoll(client, viewer, item);
        return items;
      },
      retry: false,
      refetchOnWindowFocus: 'always' as const,
      refetchInterval: (query: { state: { data?: Awaited<ReturnType<typeof api.polls>> } }) =>
        query.state.data?.some((x) => x.available && x.poll.state === 'open') ? 30000 : (false as const),
    })),
  });
  return (id: number) => {
    const query = queries[groups.findIndex((ids) => ids.includes(id))];
    const row = query?.data?.find((x) => x.content_id === id);
    return {
      item: row?.available ? row : undefined,
      error: query?.isError,
      loading: query?.isPending,
      reload: () => query?.refetch(),
    };
  };
}

export function DailyVote({
  item,
  postId,
  dialog = false,
  error = false,
  reload,
}: {
  item: DailyPoll;
  postId?: number;
  dialog?: boolean;
  error?: boolean;
  reload: () => unknown;
}) {
  const viewer = useTokenStore((s) => s.userId);
  const navigate = useNavigate(),
    location = useLocation();
  const client = useQueryClient();
  const queryKey = key(viewer, item);
  const { data } = useQuery<Snapshot>({ queryKey, enabled: false });
  const pending = useIsMutating({ mutationKey: queryKey }) > 0;
  const [expired, setExpired] = useState(false);
  const deadline = data?.deadline;
  const closed = data?.state === 'closed';
  useEffect(() => {
    if (!deadline || closed) return;
    const timer = setTimeout(
      () => {
        setExpired(true);
        void client.invalidateQueries({ queryKey: batches(viewer) });
        void client.invalidateQueries({ queryKey: ['stock-prediction-poll', item.code, viewer] });
      },
      Math.max(0, deadline - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [client, viewer, item.code, deadline, closed]);
  const vote = useMutation({
    mutationKey: queryKey,
    retry: false,
    networkMode: 'always',
    mutationFn: async (direction: PredictionDirection) => {
      await Promise.all([
        client.cancelQueries({ queryKey: batches(viewer) }),
        client.cancelQueries({ queryKey: ['stock-prediction-poll', item.code, viewer] }),
      ]);
      const result = await asViewer(viewer, (s) => api.vote(item.code, item.vote_date, direction, s, postId));
      if (!result.poll.mine || result.vote_date !== item.vote_date || result.code !== item.code)
        throw new Error('请重新核对选择');
      acceptPoll(client, viewer, result);
      if (!postId) client.setQueryData(['stock-prediction-poll', item.code, viewer], result);
    },
    onSettled: async () => {
      if (viewer !== useTokenStore.getState().userId) return;
      await Promise.all([
        client.invalidateQueries({ queryKey: batches(viewer) }),
        client.invalidateQueries({ queryKey: ['stock-prediction-poll', item.code, viewer] }),
      ]);
    },
  });
  const submit = (direction: PredictionDirection) => {
    if (client.isMutating({ mutationKey: queryKey }) || !data || Date.now() >= data.deadline || data.mine)
      return;
    if (!viewer) {
      navigate(loginPath(location.pathname + location.search + (dialog ? '#chart-' : '#post-') + postId));
      return;
    }
    vote.mutate(direction);
  };
  if (!data) return <span>正在核对投票…</span>;
  const { up_tenths: up, down_tenths: down, mine } = data;
  const ended = closed || expired || Date.now() >= data.deadline;
  return (
    <div className="daily-vote" role="group" aria-label="走势投票">
      {up === null || down === null ? (
        <span>暂无投票</span>
      ) : (
        <div className="daily-ratios">
          <div>
            <span>看涨 {(up / 10).toFixed(1)}%</span>
            <span>看跌 {(down / 10).toFixed(1)}%</span>
          </div>
          <div aria-hidden="true">
            <i style={{ width: up / 10 + '%' }} />
          </div>
        </div>
      )}
      {mine && <span role="status">你已投{labels[mine]}</span>}
      {ended ? (
        <span>投票已结束</span>
      ) : (
        !mine &&
        !error && (
          <div className="daily-buttons">
            {(['up', 'down'] as const).map((d) => (
              <Button
                key={d}
                className={'daily-' + d}
                aria-label={labels[d]}
                disabled={pending}
                onClick={() => submit(d)}
              >
                {labels[d]}
              </Button>
            ))}
          </div>
        )
      )}
      {error ? (
        <Button size="small" onClick={() => reload()}>
          投票状态未知，重新核对
        </Button>
      ) : (
        vote.isError &&
        !mine &&
        !ended && <span role="alert">{pending ? '正在核对选择…' : '未确认投票，请重新选择'}</span>
      )}
    </div>
  );
}

export function DailyChart({ item }: { item: Pick<DailyPoll, 'code' | 'vote_date'> }) {
  const identity = useTokenStore((s) => s.userId) ?? 'guest';
  const q = useStockQuote(item.code, item.vote_date, identity);
  const bar = q.latest;
  if (q.loading && !bar) return <Skeleton active />;
  if (q.error || !bar)
    return (
      <p role="alert">
        {q.empty ? '截至当日暂无日线' : q.error || '行情暂不可用'}{' '}
        <Button size="small" onClick={q.retry}>
          重试行情
        </Button>
      </p>
    );
  return (
    <div>
      <div>
        日 K · 不复权 · {bar.trade_date} · 开 {bar.open} · 高 {bar.high} · 低 {bar.low} · 收 {bar.close}
      </div>
      <TrainingKLineChart bars={q.displayed} initialVisibleBars={60} height={300} compactDates redUp />
    </div>
  );
}
