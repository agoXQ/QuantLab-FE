import type { ReactNode } from 'react';
import { Alert, Button, Skeleton } from 'antd';
import { queryDisplay, type QueryStatus } from '@/utils/queryDisplay';

type Query = QueryStatus & { refetch: () => unknown };

export function RefreshNotice({ query }: { query: Query }) {
  const state = queryDisplay(query, true);
  if (state === 'stale') return (
    <Alert type="warning" showIcon title="更新失败，当前显示上次数据"
      action={<Button size="small" onClick={() => query.refetch()}>重试</Button>} />
  );
  if (state === 'paused-refresh') return <p role="status">等待网络恢复，当前显示上次数据</p>;
  return state === 'refreshing' ? <p role="status">正在更新，当前显示上次数据…</p> : null;
}

export default function LoadState({ query, hasContent, label = '行情数据', children }: {
  query?: Query;
  hasContent: boolean;
  label?: string;
  children: ReactNode;
}) {
  if (!query) return children;
  const state = queryDisplay(query, hasContent);
  if (state === 'loading' || state === 'paused') return (
    <div role="status">
      <p>{state === 'paused' ? '等待网络恢复' : `正在加载${label}…`}</p>
      <Skeleton active paragraph={{ rows: 5 }} />
    </div>
  );
  if (state === 'failed') return (
    <Alert type="error" showIcon title={label + '加载失败'} action={<Button onClick={() => query.refetch()}>重试</Button>} />
  );
  return <><RefreshNotice query={query} />{children}</>;
}
