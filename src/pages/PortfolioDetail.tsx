import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Empty, InputNumber, Modal, Popconfirm, Row, Select, Skeleton, Space, Table, Tag, Typography } from 'antd';
import { portfolioApi } from '@/api/portfolio';
import { strategyApi } from '@/api/strategy';
import { ApiError } from '@/api/client';
import RouteButton from '@/components/RouteButton';
import MetricCard from '@/components/MetricCard';
import EquityChart from '@/components/EquityChart';
import { useTokenStore } from '@/store/auth';
import type { PortfolioItem } from '@/types';

const { Title, Text } = Typography;
const allowedWeight = (weight: number | null): weight is number => weight !== null && weight >= 0.0001 && weight <= 100;
const errorMessage = (error: unknown, fallback: string) => error instanceof ApiError && error.status < 500 ? error.message : fallback;
const privacy: Record<number, string> = { 1: '私密', 2: '公开', 3: '仅链接可见' };
const weightFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 });
const formatWeight = (weight: number) => weightFormat.format(weight);
const displayWeightInput = (value: number | string | null | undefined, info: { userTyping: boolean; input: string }) => {
  if (info.userTyping) return info.input;
  return value === undefined || value === null || value === '' ? '' : formatWeight(Number(value));
};

export default function PortfolioDetail() {
  const { id } = useParams<{ id: string }>();
  const pid = Number(id);
  const userId = useTokenStore((state) => state.userId);
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [strategyId, setStrategyId] = useState<number>();
  const [search, setSearch] = useState('');
  const [keyword, setKeyword] = useState('');
  const [remainingOverride, setRemainingOverride] = useState<number | null>();
  const [editing, setEditing] = useState<PortfolioItem | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setKeyword(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const portfolioQuery = useQuery({
    queryKey: ['portfolio', pid, userId],
    queryFn: () => portfolioApi.get(pid),
    enabled: Number.isSafeInteger(pid) && pid > 0,
  });

  const portfolio = portfolioQuery.data;
  const isOwner = !!portfolio && portfolio.owner_id === userId;
  const version = portfolio?.current_version ?? 0;
  const items = portfolio?.items ?? [];
  const totalWeight = items.reduce((total, item) => total + item.weight, 0);
  const canPublish = Math.abs(Math.round(totalWeight * 10000) - 1000000) <= 10;
  const remaining = Math.max(0, Number((100 - totalWeight).toFixed(4)));
  const weight = remainingOverride === undefined ? (remaining || null) : remainingOverride;

  const strategies = useQuery({
    queryKey: ['portfolio-strategy-options', userId, keyword],
    queryFn: async () => {
      const [own, publicList] = await Promise.all([
        strategyApi.list({ author_id: userId!, keyword, limit: 25 }),
        strategyApi.list({ keyword, limit: 25 }),
      ]);
      return Array.from(new Map([...own.items, ...publicList.items].map((strategy) => [strategy.id, strategy])).values());
    },
    enabled: isOwner,
    staleTime: 30_000,
  });
  const searching = strategies.isFetching || search.trim() !== keyword;
  const options = (strategies.data ?? []).map((strategy) => ({
    value: strategy.id,
    label: strategy.title,
    disabled: items.some((item) => item.strategy_id === strategy.id),
  }));

  const { data: analytics } = useQuery({
    queryKey: ['portfolio-analytics', pid, userId, version],
    queryFn: () => portfolioApi.getAnalytics(pid),
    enabled: version > 0,
  });

  const { data: equity } = useQuery({
    queryKey: ['portfolio-equity', pid, userId, version],
    queryFn: () => portfolioApi.getEquityCurve(pid),
    enabled: version > 0,
  });

  const refreshPortfolio = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['portfolio', pid, userId] }),
      qc.invalidateQueries({ queryKey: ['portfolios', userId] }),
    ]);
  };

  const addItem = useMutation({
    mutationFn: (input: { strategy_id: number; weight: number }) => portfolioApi.addItem(pid, input),
    onSuccess: async () => {
      setStrategyId(undefined);
      setSearch('');
      setRemainingOverride(undefined);
      await refreshPortfolio();
      message.success('已添加策略');
    },
    onError: (error) => message.error(errorMessage(error, '添加策略失败，请重试')),
  });

  const removeItem = useMutation({
    mutationFn: (itemId: number) => portfolioApi.removeItem(pid, itemId),
    onSuccess: async () => {
      await refreshPortfolio();
      message.success('已移除策略');
    },
    onError: (error) => message.error(errorMessage(error, '移除策略失败，请重试')),
  });

  const updateWeight = useMutation({
    mutationFn: (item: PortfolioItem) => portfolioApi.updateWeights(pid, [{ strategy_id: item.strategy_id, weight: item.weight }]),
    onSuccess: async () => {
      setEditing(null);
      await refreshPortfolio();
      message.success('权重已保存');
    },
    onError: (error) => message.error(errorMessage(error, '保存权重失败，请重试')),
  });

  const publish = useMutation({
    mutationFn: () => portfolioApi.publish(pid),
    onSuccess: async () => {
      await refreshPortfolio();
      message.success('组合版本已发布');
    },
    onError: (error) => message.error(errorMessage(error, '发布失败，请重试')),
  });

  if (portfolioQuery.isLoading) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (portfolioQuery.error && !(portfolioQuery.error instanceof ApiError && [403, 404].includes(portfolioQuery.error.status))) {
    return <Alert type="error" showIcon title="组合加载失败" action={<Button onClick={() => portfolioQuery.refetch()}>重试</Button>} />;
  }
  if (!portfolio) return <Empty description="组合不存在或无权查看"><RouteButton to="/portfolios">返回我的组合</RouteButton></Empty>;

  const busy = addItem.isPending || removeItem.isPending || updateWeight.isPending || publish.isPending;
  const columns = [
    {
      title: '策略',
      key: 'strategy',
      render: (_: unknown, item: PortfolioItem) => item.strategy_name
        ? <Link to={`/strategies/${item.strategy_id}`}>{item.strategy_name}</Link>
        : <Text type="secondary">策略 #{item.strategy_id}</Text>,
    },
    {
      title: '权重',
      dataIndex: 'weight',
      align: 'right' as const,
      render: (value: number) => `${formatWeight(value)}%`,
    },
    ...(isOwner ? [{
      title: '操作',
      key: 'actions',
      render: (_: unknown, item: PortfolioItem) => (
        <Space wrap>
          <Button type="link" size="small" disabled={busy} onClick={() => setEditing(item)}>改权重</Button>
          <Popconfirm title="从组合移除此策略？" okText="移除" cancelText="取消" onConfirm={() => removeItem.mutateAsync(item.id).catch(() => {})}>
            <Button type="link" size="small" danger disabled={busy}>移除</Button>
          </Popconfirm>
        </Space>
      ),
    }] : []),
  ];

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      <Link to="/portfolios">返回我的组合</Link>
      <Card>
        <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <Title level={3} style={{ marginTop: 0 }}>{portfolio.name}</Title>
            <Space wrap><Tag>{privacy[portfolio.visibility]}</Tag><Tag>{version ? `v${version}` : '草稿'}</Tag></Space>
            {portfolio.description && <Typography.Paragraph style={{ marginTop: 12 }}>{portfolio.description}</Typography.Paragraph>}
          </div>
          {isOwner && (
            <Space orientation="vertical" size={6}>
              <Button type="primary" disabled={!canPublish || busy} loading={publish.isPending} onClick={() => publish.mutate()}>发布版本</Button>
              {!canPublish && <Text type="secondary">权重合计 100% 后可发布</Text>}
            </Space>
          )}
        </div>
      </Card>

      <Card title="组合策略" extra={<Text strong>权重合计 {formatWeight(totalWeight)}%</Text>}>
        {isOwner && (
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!busy && strategyId && allowedWeight(weight)) addItem.mutate({ strategy_id: strategyId, weight });
          }}>
            <Row gutter={[12, 12]} align="bottom" style={{ marginBottom: 16 }}>
              <Col xs={24} sm={13}>
                <label htmlFor="portfolio-strategy" style={{ display: 'block' }}>策略名称</label>
                <Select
                  id="portfolio-strategy" style={{ width: '100%', marginTop: 4 }}
                  placeholder="搜索我的策略或公开策略" value={strategyId} onChange={setStrategyId}
                  showSearch={{ searchValue: search, onSearch: setSearch, filterOption: false }}
                  options={searching ? [] : options} allowClear loading={searching}
                  notFoundContent={searching ? '正在查找…' : strategies.isError ? '策略加载失败' : '没有匹配的策略'}
                />
              </Col>
              <Col xs={12} sm={6}>
                <label htmlFor="portfolio-weight" style={{ display: 'block' }}>权重（%）</label>
                <InputNumber id="portfolio-weight" placeholder="输入权重" min={0.0001} max={100} precision={4} formatter={displayWeightInput}
                  value={weight} onChange={setRemainingOverride} style={{ display: 'block', width: '100%', marginTop: 4 }} />
              </Col>
              <Col xs={12} sm={5}>
                <Button block htmlType="submit" disabled={!strategyId || !allowedWeight(weight) || busy} loading={addItem.isPending}>添加策略</Button>
              </Col>
            </Row>
          </form>
        )}
        <Table rowKey="id" size="small" scroll={{ x: 'max-content' }} dataSource={items}
          columns={columns} pagination={false} locale={{ emptyText: '暂无策略，添加后可在这里调整权重' }} />
      </Card>

      {version > 0 && <Card title="组合表现">
        {analytics && (
          <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
            <Col xs={12} md={6}><MetricCard title="累计收益" value={analytics.total_return * 100} precision={2} suffix="%" /></Col>
            <Col xs={12} md={6}><MetricCard title="年化收益" value={analytics.annual_return * 100} precision={2} suffix="%" /></Col>
            <Col xs={12} md={6}><MetricCard title="夏普比率" value={analytics.sharpe_ratio} precision={2} /></Col>
            <Col xs={12} md={6}><MetricCard title="最大回撤" value={analytics.max_drawdown * 100} precision={2} suffix="%" /></Col>
          </Row>
        )}
        {equity?.length ? <EquityChart points={equity} /> : <Empty description="暂无组合表现数据" />}
      </Card>}

      <Modal title="调整策略权重" open={!!editing} onCancel={() => setEditing(null)} okText="保存权重"
        confirmLoading={updateWeight.isPending} okButtonProps={{ disabled: !editing || !allowedWeight(editing.weight) }}
        onOk={() => { if (editing && allowedWeight(editing.weight)) updateWeight.mutate(editing); }}>
        {editing && <Space orientation="vertical">
          <Text>{editing.strategy_name || `策略 #${editing.strategy_id}`}</Text>
          <label htmlFor="edit-portfolio-weight">权重（%）</label>
          <InputNumber id="edit-portfolio-weight" value={editing.weight || null} min={0.0001} max={100} precision={4} formatter={displayWeightInput}
            onChange={(value) => setEditing({ ...editing, weight: value ?? 0 })} />
        </Space>}
      </Modal>
    </Space>
  );
}
