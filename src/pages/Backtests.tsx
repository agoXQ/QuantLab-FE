import { replayIsActive, replayLabel, replayReason } from '@/utils/replayMigration';
import { QUANTLAB_PROFILE, resolveFormulaProfile } from '@/dsl/profile';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Progress, Space, Table, Tag, Typography, Grid } from 'antd';
import { LineChartOutlined } from '@ant-design/icons';
import type { TableColumnsType } from 'antd';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import RouteButton from '@/components/RouteButton';
import { backtestApi } from '@/api/backtest';
import dayjs from 'dayjs';
import type { BacktestJob } from '@/types';

const { Title, Text } = Typography;

const statusLabels: Record<string, string> = { COMPLETED: '已完成', RUNNING: '运行中', QUEUED: '排队中', FAILED: '失败', CANCELLED: '已取消' };

const statusColor: Record<string, string> = {
  COMPLETED: 'green',
  RUNNING: 'processing',
  QUEUED: 'default',
  FAILED: 'red',
  CANCELLED: 'orange',
};

export default function Backtests() {
  const navigate = useNavigate();
  const mobile = !Grid.useBreakpoint().md;
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['backtests'],
    queryFn: () => backtestApi.list({ limit: 100 }),
    staleTime: 30_000,
    refetchInterval: (q) => {
      const items = q.state.data?.items ?? [];
      return items.some((item) => resolveFormulaProfile(item.formula_profile) !== QUANTLAB_PROFILE && (item.status === 'RUNNING' || item.status === 'QUEUED') || replayIsActive(item.replay_migration)) ? 3000 : false;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: number) => backtestApi.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['backtests'] }),
  });

  const retryMutation = useMutation({
    mutationFn: (id: number) => backtestApi.retry(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['backtests'] }),
  });

  const columns: TableColumnsType<BacktestJob> = [
    {
      title: '任务 ID',
      dataIndex: 'id',
      width: 80,
      render: (id: number) => <Text style={{ fontFamily: 'monospace' }}>#{id}</Text>,
    },
    {
      title: '策略',
      dataIndex: 'strategy_id',
      render: (sid: number) => (
        <a onClick={() => navigate(`/strategies/${sid}`)} style={{ color: '#16c784' }}>策略 #{sid}</a>
      ),
    },
    { title: '回测区间', width: 220, render: (_: unknown, r: BacktestJob) => `${r.start_date} → ${r.end_date}` },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (s: string, r) => <Space wrap>
        <Tag bordered={false} color={statusColor[s] ?? 'default'}>{statusLabels[s] ?? s}</Tag>
        {r.replay_migration && <Tag bordered={false}>{replayLabel(r.replay_migration)} {replayReason(r.replay_migration)}</Tag>}
      </Space>,
    },
    {
      title: '进度',
      dataIndex: 'progress',
      width: 180,
      render: (_: unknown, r: BacktestJob) => {
        const percent = Math.min(100, Math.max(0, Math.round((r.progress ?? 0) * 1000) / 10));
        if (r.status === 'COMPLETED') return <Progress percent={100} size="small" />;
        if (r.status === 'FAILED' || r.status === 'CANCELLED') return <Text type="secondary" ellipsis>{r.error_message || '—'}</Text>;
        return <Progress percent={percent} size="small" status={r.status === 'RUNNING' ? 'active' : 'normal'} />;
      },
    },
    { title: '初始资金', dataIndex: 'initial_capital', width: 120, align: 'right' as const, render: (v: number) => <Text style={{ fontFamily: 'monospace' }}>{v?.toLocaleString() ?? '—'}</Text> },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      width: 160,
      render: (t: number) => (t ? dayjs.unix(t).format('YYYY-MM-DD HH:mm') : '—'),
    },
    {
      title: '操作',
      width: 150,
      render: (_: unknown, r: BacktestJob) => {
        const historic = resolveFormulaProfile(r.formula_profile) === QUANTLAB_PROFILE;
        const running = !historic && (r.status === 'RUNNING' || r.status === 'QUEUED');
        const retryable = !historic && (r.status === 'FAILED' || r.status === 'CANCELLED');
        return (
          <Space onClick={(event) => event.stopPropagation()}>
            {running && (
              <Button danger size="small" loading={cancelMutation.isPending} onClick={() => cancelMutation.mutate(r.id)}>
                取消
              </Button>
            )}
            {retryable && (
              <Button type="primary" size="small" loading={retryMutation.isPending} onClick={() => retryMutation.mutate(r.id)}>
                重试
              </Button>
            )}
            {r.replay_migration?.status === 'succeeded' && r.replay_migration.target_job_id && (
              <Button size="small" onClick={() => navigate(`/backtests/${r.replay_migration?.target_job_id}`)}>重算结果</Button>
            )}
            <Button size="small" onClick={() => navigate(`/backtests/${r.id}`)}>详情</Button>
          </Space>
        );
      },
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Space>
        <LineChartOutlined style={{ fontSize: 20, color: '#16c784' }} />
        <Title level={4} style={{ margin: 0 }}>我的回测</Title>
      </Space>
      {isError ? <Alert type="error" showIcon title="回测记录加载失败" action={<Button onClick={() => refetch()}>重试</Button>} /> : <Card styles={{ body: { padding: 0 } }}>
        <Table
          dataSource={data?.items ?? []}
          showHeader={!mobile}
          columns={mobile ? [{ key: 'summary', render: (_: unknown, r: BacktestJob) => (
            <article className="mobile-record">
              <div className="mobile-record-heading">
                <a className="mobile-record-title" onClick={() => navigate(`/backtests/${r.id}`)}>回测 #{r.id}</a>
                <Tag color={statusColor[r.status]}>{statusLabels[r.status] ?? r.status}</Tag>
                {r.replay_migration && <Tag>{replayLabel(r.replay_migration)} {replayReason(r.replay_migration)}</Tag>}
              </div>
              <a onClick={(event) => { event.stopPropagation(); navigate(`/strategies/${r.strategy_id}`); }}>策略 #{r.strategy_id}</a>
              <dl className="mobile-record-details">
                <div><dt>回测区间</dt><dd>{r.start_date}<br />至 {r.end_date}</dd></div>
                <div><dt>初始资金</dt><dd>{r.initial_capital?.toLocaleString() ?? '—'}</dd></div>
                <div><dt>创建时间</dt><dd>{r.created_at ? dayjs.unix(r.created_at).format('YYYY-MM-DD HH:mm') : '—'}</dd></div>
              </dl>
              <div className="mobile-record-progress">{columns[4].render!(undefined, r, 0) as ReactNode}</div>
              <div className="mobile-record-actions">{columns[7].render!(undefined, r, 0) as ReactNode}</div>
            </article>
          ) }] : columns}
          scroll={mobile ? undefined : { x: 1100 }}
          rowKey="id"
          loading={isLoading}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          size="middle"
          locale={{ emptyText: <Empty description="暂无回测记录">
            <Space wrap>
              <RouteButton type="primary" to="/strategies">选择策略开始回测</RouteButton>
              <Link to="/learn/backtest">查看示例回测</Link>
            </Space>
          </Empty> }}
          onRow={(r) => ({ onClick: () => navigate(`/backtests/${r.id}`), style: { cursor: 'pointer' } })}
        />
      </Card>}
    </Space>
  );
}
