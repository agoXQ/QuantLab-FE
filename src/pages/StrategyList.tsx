import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Table, Input, Tag, Typography, Space, Segmented, Empty, Button, Grid } from 'antd';
import { SearchOutlined, PlusOutlined } from '@ant-design/icons';
import type { TableColumnsType } from 'antd';
import type { ReactNode } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { strategyApi } from '@/api/strategy';
import { useTokenStore } from '@/store/auth';
import type { Strategy } from '@/types';

const { Link, Text, Title } = Typography;

const statusLabels: Record<number, { text: string; color: string }> = {
  1: { text: '草稿', color: 'default' },
  2: { text: '已发布', color: 'green' },
  3: { text: '已归档', color: 'orange' },
};

const visibilityLabels: Record<number, { text: string; color: string }> = {
  1: { text: '私有', color: 'default' },
  2: { text: '公开', color: 'green' },
  3: { text: '不列出', color: 'orange' },
};

export default function StrategyList() {
  const navigate = useNavigate();
  const mobile = !Grid.useBreakpoint().md;
  const userId = useTokenStore((state) => state.userId);
  const signedIn = useTokenStore((state) => state.isAuthenticated);
  const [keyword, setKeyword] = useState('');
  const [sort, setSort] = useState<string>('favorite_count');
  const [scope, setScope] = useState<'square' | 'mine'>('square');

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['strategies', scope, userId, keyword, sort],
    queryFn: () => strategyApi.list({ keyword, sort, author_id: scope === 'mine' && userId ? userId : undefined, limit: 50 }),
    staleTime: 30_000,
  });

  const columns: TableColumnsType<Strategy> = [
    {
      title: '策略名称',
      dataIndex: 'title',
      render: (title: string, r: Strategy) => (
        <RouterLink onClick={(event) => event.stopPropagation()} to={`/strategies/${r.id}`} style={{ color: '#e6edf3', fontWeight: 500 }}>
          {title}
        </RouterLink>
      ),
    },
    {
      title: '作者',
      dataIndex: 'author_name',
      width: 140,
      ellipsis: true,
      render: (name: string, r: Strategy) =>
        signedIn && r.author_id ? (
          <Link
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/u/${r.author_id}`);
            }}
          >
            {name || `用户 #${r.author_id}`}
          </Link>
        ) : (
          <Text type="secondary">{name || '匿名用户'}</Text>
        ),
    },
    {
      title: '分类',
      dataIndex: 'category',
      width: 100,
      render: (c: string) => (c ? <Tag bordered={false}>{c}</Tag> : <span style={{ color: '#484f58' }}>—</span>),
    },
    {
      title: '标签',
      dataIndex: 'tags',
      width: 200,
      render: (tags: string[]) =>
        tags?.length ? (
          <Space size={4} wrap>
            {tags.slice(0, 3).map((t) => (
              <Tag key={t} bordered={false} color="cyan" style={{ fontSize: 11 }}>{t}</Tag>
            ))}
          </Space>
        ) : (
          <span style={{ color: '#484f58' }}>—</span>
        ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (s: number) => {
        const meta = statusLabels[s] ?? { text: '未知', color: 'default' };
        return <Tag bordered={false} color={meta.color}>{meta.text}</Tag>;
      },
    },
    {
      title: '可见性',
      dataIndex: 'visibility',
      width: 90,
      render: (v: number) => {
        const meta = visibilityLabels[v] ?? { text: '—', color: 'default' };
        return <Tag bordered={false} color={meta.color}>{meta.text}</Tag>;
      },
    },
    { title: '收藏', dataIndex: 'favorite_count', width: 80, align: 'right' as const, sorter: (a: Strategy, b: Strategy) => a.favorite_count - b.favorite_count },
    { title: 'Fork', dataIndex: 'fork_count', width: 80, align: 'right' as const },
    { title: '浏览', dataIndex: 'view_count', width: 80, align: 'right' as const },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="strategy-list-header">
        <Space direction="vertical" size={2}>
          <Title level={4} style={{ margin: 0 }}>{scope === 'square' ? '策略广场' : '我的策略'}</Title>
          <Text type="secondary">{scope === 'square' ? '浏览公开策略，查看规则与版本。' : '管理草稿、私有策略和已发布策略。'}</Text>
        </Space>
        <Space className={signedIn ? "strategy-list-controls" : "public-strategy-controls"} wrap>
          {signedIn && <Segmented
            value={scope}
            onChange={(v) => setScope(v as 'square' | 'mine')}
            options={[
              { label: '策略广场', value: 'square' },
              { label: '我的策略', value: 'mine' },
            ]}
          />}
          {signedIn && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/strategies/new')}>新建策略</Button>}
          <Input
            aria-label="搜索策略"
            placeholder="搜索策略名称、标签..."
            prefix={<SearchOutlined style={{ color: '#484f58' }} />}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            allowClear
            style={{ width: 280 }}
          />
          <Segmented
            value={sort}
            onChange={(v) => setSort(v as string)}
            options={[
              { label: '最热', value: 'favorite_count' },
              { label: '最新', value: 'created_at' },
              { label: '浏览', value: 'view_count' },
            ]}
          />
        </Space>
      </div>
      {isError ? <Alert type="error" showIcon title="策略列表加载失败" action={<Button onClick={() => refetch()}>重试</Button>} /> : <Card styles={{ body: { padding: 0 } }}>
        <Table
          dataSource={data?.items ?? []}
          showHeader={!mobile}
          columns={mobile ? [{ key: 'summary', render: (_: unknown, r: Strategy) => (
            <article className="mobile-record">
              <RouterLink className="mobile-record-title" onClick={(event) => event.stopPropagation()} to={`/strategies/${r.id}`}>{r.title}</RouterLink>
              <div className="mobile-record-meta">
                <Tag color={statusLabels[r.status]?.color}>{statusLabels[r.status]?.text ?? '未知'}</Tag>
                <Tag>{visibilityLabels[r.visibility]?.text ?? '—'}</Tag>
                {r.category && <Tag>{r.category}</Tag>}
              </div>
              <div className="mobile-record-author">作者：{columns[1].render!(r.author_name, r, 0) as ReactNode}</div>
              {!!r.tags?.length && <div className="mobile-record-meta">{r.tags.slice(0, 3).map(tag => <Tag key={tag}>{tag}</Tag>)}</div>}
              <dl className="mobile-record-metrics">
                <div><dt>收藏</dt><dd>{r.favorite_count ?? 0}</dd></div>
                <div><dt>Fork</dt><dd>{r.fork_count ?? 0}</dd></div>
                <div><dt>浏览</dt><dd>{r.view_count ?? 0}</dd></div>
              </dl>
            </article>
          ) }] : columns}
          scroll={mobile ? undefined : { x: 1100 }}
          rowKey="id"
          loading={isLoading}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          size="middle"
          locale={{ emptyText: <Empty description="暂无策略" /> }}
          onRow={(r) => ({ onClick: () => navigate(`/strategies/${r.id}`), style: { cursor: 'pointer' } })}
        />
      </Card>}
    </Space>
  );
}
