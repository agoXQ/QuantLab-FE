import { PersonalResearch } from '@/features/research/workspace/PersonalResearch';
import { useTokenStore } from '@/store/auth';
import ResponsiveStatistic from '@/components/ResponsiveStatistic';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Table, Tag, Typography, Skeleton, Empty, Segmented, Row, Col, Space } from 'antd';
import { ArrowUpOutlined, ArrowDownOutlined, TrophyOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { rankingApi } from '@/api/ranking';
import { strategyApi } from '@/api/strategy';
import { dashboardApi } from '@/api/dashboard';
import RouteButton from '@/components/RouteButton';
import MetricValue from '@/components/MetricValue';
import type { RankingItem, Strategy } from '@/types';

const { Title, Text } = Typography;

const periodLabels: Record<string, number> = {
  全部: 6,
  近1年: 5,
  近3月: 3,
};

function numberValue(value?: number | null) {
  return Number.isFinite(value) ? (value as number) : 0;
}

export default function Dashboard() {
  const uid = useTokenStore((s) => s.userId);
  const navigate = useNavigate();
  const [period, setPeriod] = useState<string>('全部');

  const { data: metrics, isError: metricsError } = useQuery({
    queryKey: ['dashboard', 'metrics'],
    queryFn: dashboardApi.metrics,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  const {
    data: ranking,
    isLoading: rankLoading,
    isError: rankError,
    refetch: refetchRank,
  } = useQuery({
    queryKey: ['ranking', period],
    queryFn: () => rankingApi.list({ type: 1, period: periodLabels[period], limit: 10 }),
    staleTime: 60_000,
  });

  const {
    data: hotStrategies,
    isLoading: hotLoading,
    isError: hotError,
    refetch: refetchHot,
  } = useQuery({
    queryKey: ['strategies', 'hot'],
    queryFn: () => strategyApi.list({ sort: 'favorite_count', limit: 6 }),
    staleTime: 60_000,
  });

  const rankColumns = [
    {
      title: '#',
      dataIndex: 'rank',
      width: 50,
      render: (rank: number) => {
        const color = rank === 1 ? '#f0b90b' : rank === 2 ? '#c0c0c0' : rank === 3 ? '#cd7f32' : '#8b949e';
        return <Text style={{ color, fontWeight: 700, fontFamily: 'monospace' }}>{rank}</Text>;
      },
    },
    {
      title: '策略',
      dataIndex: 'strategy_name',
      width: 180,
      ellipsis: true,
      render: (name: string, record: RankingItem) => (
        <Link
          to={`/strategies/${record.strategy_id}`}
          onClick={(e) => e.stopPropagation()}
          style={{ color: '#e6edf3' }}
        >
          {name}
        </Link>
      ),
    },
    {
      title: '作者',
      dataIndex: 'author_name',
      width: 120,
      render: (name: string) => <Text style={{ color: '#8b949e', fontSize: 12 }}>{name}</Text>,
    },
    {
      title: '累计收益',
      dataIndex: 'total_return',
      width: 110,
      align: 'right' as const,
      sorter: (a: RankingItem, b: RankingItem) => numberValue(a.total_return) - numberValue(b.total_return),
      render: (v: number) => <MetricValue value={v * 100} suffix="%" precision={2} />,
    },
    {
      title: '夏普',
      dataIndex: 'sharpe_ratio',
      width: 80,
      align: 'right' as const,
      render: (v: number) => <Text style={{ fontFamily: 'monospace' }}>{numberValue(v).toFixed(2)}</Text>,
    },
    {
      title: '最大回撤',
      dataIndex: 'max_drawdown',
      width: 100,
      align: 'right' as const,
      render: (v: number) => <MetricValue value={v * 100} suffix="%" precision={2} />,
    },
    {
      title: '胜率',
      dataIndex: 'win_rate',
      width: 80,
      align: 'right' as const,
      render: (v: number) => <Text style={{ fontFamily: 'monospace' }}>{(numberValue(v) * 100).toFixed(1)}%</Text>,
    },
    {
      title: '变动',
      dataIndex: 'rank_change',
      width: 60,
      align: 'center' as const,
      render: (change: number) =>
        change > 0 ? (
          <Text style={{ color: '#16c784' }}>
            <ArrowUpOutlined />
            {change}
          </Text>
        ) : change < 0 ? (
          <Text style={{ color: '#ea3943' }}>
            <ArrowDownOutlined />
            {-change}
          </Text>
        ) : (
          <Text style={{ color: '#a2b2c2' }}>—</Text>
        ),
    },
  ];

  return (
    <section className="research-page">
      {uid && <PersonalResearch uid={uid} />}
      <Card title="快捷工具">
        <Space wrap>
          <RouteButton to="/trainings">开始 K 线训练</RouteButton>
          <RouteButton to="/strategies">选择策略回测</RouteButton>
          <RouteButton to="/markets">股票看板</RouteButton>
          <Link to="/learn">入门教程</Link>
        </Space>
      </Card>
      {/* Hero metrics strip */}
      <Row gutter={16}>
        {[
          {
            label: '活跃策略',
            value: metrics?.active_strategies?.toLocaleString('zh-CN') ?? '—',
            sub: '近30天执行回测',
          },
          { label: '今日回测', value: metrics?.today_backtests?.toLocaleString('zh-CN') ?? '—', sub: '北京时间' },
          {
            label: '社区创作者',
            value: metrics?.community_creators?.toLocaleString('zh-CN') ?? '—',
            sub: '已开通且账户正常',
          },
          { label: '数据覆盖', value: '5000+', sub: 'A股全市场' },
        ].map((m) => (
          <Col xs={12} md={6} key={m.label}>
            <Card size="small">
              <ResponsiveStatistic title={m.label} value={m.value} styles={{ content: { fontWeight: 650 } }} />
              <Text style={{ fontSize: 11, color: '#a2b2c2', display: 'block' }}>{m.sub}</Text>
            </Card>
          </Col>
        ))}
      </Row>

      {metricsError && <Alert type="warning" showIcon message="平台统计暂时不可用，请稍后重试" />}

      {rankError && hotError ? (
        <Alert
          type="warning"
          title="社区推荐暂时不可用"
          action={
            <Button
              onClick={() => {
                void refetchHot();
                void refetchRank();
              }}
            >
              重试推荐
            </Button>
          }
        />
      ) : (
        <Row className="panel-pair" gutter={[24, 12]}>
          {/* Ranking table */}
          <Col xs={24} md={16}>
            <Card
              title={
                <Space>
                  <TrophyOutlined style={{ color: '#f0b90b' }} />
                  <Title level={5} style={{ margin: 0 }}>
                    策略排行榜
                  </Title>
                </Space>
              }
              extra={
                <Segmented
                  size="small"
                  value={period}
                  onChange={(v) => setPeriod(v as string)}
                  options={['全部', '近1年', '近3月']}
                />
              }
              styles={{ body: { padding: 0 } }}
            >
              {rankLoading ? (
                <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />
              ) : rankError ? (
                <Alert
                  type="error"
                  showIcon
                  title="排行榜加载失败"
                  action={<Button onClick={() => refetchRank()}>重试</Button>}
                />
              ) : ranking && ranking.items.length > 0 ? (
                <Table
                  dataSource={ranking.items}
                  columns={rankColumns}
                  rowKey="strategy_id"
                  pagination={false}
                  size="middle"
                  tableLayout="fixed"
                  scroll={{ x: rankColumns.reduce((sum, column) => sum + column.width, 0) }}
                  onRow={(r) => ({
                    onClick: () => navigate(`/strategies/${r.strategy_id}`),
                    style: { cursor: 'pointer' },
                  })}
                />
              ) : (
                <Empty description="暂无排行数据" style={{ padding: 48 }} />
              )}
            </Card>
          </Col>

          {/* Hot strategies sidebar */}
          <Col xs={24} md={8}>
            <Card
              title={
                <Title level={5} style={{ margin: 0 }}>
                  热门策略
                </Title>
              }
              styles={{ body: { padding: 12 } }}
            >
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                {(hotStrategies?.items ?? []).map((s: Strategy) => (
                  <Link className="study-recommendation" key={s.id} to={`/strategies/${s.id}`}>
                    <Card size="small" hoverable style={{ background: '#11161d', border: '1px solid #21262d' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                        <Text strong ellipsis style={{ maxWidth: 160 }}>
                          {s.title}
                        </Text>
                        {s.category && (
                          <Tag bordered={false} color="green">
                            {s.category}
                          </Tag>
                        )}
                      </div>
                      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
                        <Text style={{ fontSize: 11, color: '#8b949e' }}>收藏 {s.favorite_count}</Text>
                        <Text style={{ fontSize: 11, color: '#8b949e' }}>Fork {s.fork_count}</Text>
                        <Text style={{ fontSize: 11, color: '#8b949e' }}>浏览 {s.view_count}</Text>
                      </div>
                    </Card>
                  </Link>
                ))}
                {hotLoading ? (
                  <Skeleton active paragraph={{ rows: 2 }} />
                ) : hotError ? (
                  <Alert
                    type="error"
                    showIcon
                    title="热门策略加载失败"
                    action={<Button onClick={() => refetchHot()}>重试</Button>}
                  />
                ) : (
                  !hotStrategies?.items.length && <Empty description="暂无策略" style={{ padding: 24 }} />
                )}
              </Space>
            </Card>
          </Col>
        </Row>
      )}
    </section>
  );
}
