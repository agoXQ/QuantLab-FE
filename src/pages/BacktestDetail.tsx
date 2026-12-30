import { FilterNote } from '@/features/FilterNote';
import { isDelistedHolding, failureText, jobPercent, phaseText, previewLink } from '@/utils/jobDiagnostic';
import { daily, jobColor, jobLabel, orderLabel, reason, sideColor, sideLabel, signalLabel } from '@/features/research/shared/backtestLabels';
import { useState } from 'react';
import { Select } from 'antd';
import { queueText } from '@/utils/queueText';
import { useParams, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Row,
  Col,
  Card,
  Typography,
  Space,
  Button,
  Tag,
  Skeleton,
  Empty,
  Descriptions,
  Table,
  Divider,
  Tabs,
  Alert,
  Progress,
} from 'antd';
import { ArrowLeftOutlined, LineChartOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { backtestApi } from '@/api/backtest';
import { versionLabel } from '@/features/research/hub';
import { replayIsActive, replayLabel, replayReason } from '@/utils/replayMigration';
import { QUANTLAB_PROFILE, resolveFormulaProfile, formulaProfileLabel } from '@/dsl/profile';
import MobileSection from '@/components/MobileSection';
import MetricCard from '@/components/MetricCard';
import MetricValue from '@/components/MetricValue';
import EquityChart from '@/components/EquityChart';
import { settlementSummary } from '@/utils/settlement';
import type { BacktestOrder, Trade, Position, BacktestExplanation } from '@/types';

const { Title, Text } = Typography;

function finiteNumber(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatNumber(value: unknown, precision = 2): string {
  const num = finiteNumber(value);
  return num === null ? '—' : num.toFixed(precision);
}

function formatInteger(value: unknown): string {
  const num = finiteNumber(value);
  return num === null ? '—' : Math.round(num).toLocaleString();
}

function formatTimestamp(value: unknown): string {
  const num = finiteNumber(value);
  return num === null || num <= 0 ? '—' : dayjs.unix(num).format('YYYY-MM-DD HH:mm');
}

export default function BacktestDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const jobId = Number(id);

  const { data: jobBundle, isLoading } = useQuery({
    queryKey: ['backtest', jobId],
    queryFn: () => backtestApi.get(jobId),
    enabled: !!jobId,
    refetchInterval: (q) => {
      const st = q.state.data?.job.status;
      if (q.state.data?.job.quota_status === 'pending') return 10000;
      return resolveFormulaProfile(q.state.data?.job.formula_profile) !== QUANTLAB_PROFILE && (st === 'RUNNING' || st === 'QUEUED' || st === 'CREATED') || replayIsActive(q.state.data?.job.replay_migration) ? 3000 : false;
    },
  });

  const { data: report, isError: reportError, refetch: reloadReport } = useQuery({
    retry: false,
    queryKey: ['backtest-report', jobId],
    queryFn: () => backtestApi.getReport(jobId),
    enabled: !!jobId && jobBundle?.job.status === 'COMPLETED',
  });

  const { data: tradesPage } = useQuery({
    queryKey: ['backtest-trades', jobId],
    queryFn: () => backtestApi.getTrades(jobId, { limit: 100 }),
    enabled: !!jobId && jobBundle?.job.status === 'COMPLETED',
  });

  const orders = useInfiniteQuery({
    queryKey: ['backtest-orders', jobId],
    initialPageParam: '0',
    queryFn: ({ pageParam }) => backtestApi.getOrders(jobId, { limit: 100, cursor: pageParam }),
    getNextPageParam: (page) => page.cursor?.has_more ? page.cursor.next_cursor : undefined,
    enabled: !!jobId && jobBundle?.job.status === 'COMPLETED',
  });

  const orderItems = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const { data: positions } = useQuery({
    queryKey: ['backtest-positions', jobId],
    queryFn: () => backtestApi.getPositions(jobId),
    enabled: !!jobId && jobBundle?.job.status === 'COMPLETED',
  });

  const { data: explanations } = useQuery({
    queryKey: ['backtest-explanations', jobId],
    queryFn: () => backtestApi.getExplanations(jobId, { limit: 500 }),
    enabled: !!jobId && jobBundle?.job.status === 'COMPLETED',
  });

  const retryMutation = useMutation({
    mutationFn: () => backtestApi.retry(jobId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backtest', jobId] });
      qc.invalidateQueries({ queryKey: ['backtests'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => backtestApi.cancel(jobId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backtest', jobId] });
      qc.invalidateQueries({ queryKey: ['backtests'] });
    },
  });

  if (isLoading) return <Skeleton active paragraph={{ rows: 10 }} />;
  const job = jobBundle?.job;
  if (!job) return <Empty description="回测任务不存在" />;

  const settlement: Record<string,string> = {
    pending: '额度待核对，正在同步结算结果', consumed: '已使用 1 次回测额度',
    held: '已预占 1 次回测额度', released: '预占额度已释放，本次未扣额',
    refunded: '已返还 1 次回测额度', unknown: '额度状态暂不可用，请稍后核对',
  };
  const fromMcp = job.mcp_charged === true;
  const replay = job.replay_migration;
  const historic = resolveFormulaProfile(job.formula_profile) === QUANTLAB_PROFILE;
  const done = job.status === 'COMPLETED';
  const running = job.status === 'RUNNING' || job.status === 'QUEUED';
  const delisted = isDelistedHolding(job);
  const failed = job.status === 'FAILED' || job.status === 'CANCELLED';
  const progress = jobPercent(job);
  const executionMode = jobBundle?.config?.execution_mode === 'rebalance' ? '组合轮动/再平衡' : '交易型策略';

  const tradeColumns = [
    { title: '交易时间', dataIndex: 'trade_time', width: 160, render: formatTimestamp },
    { title: '代码', dataIndex: 'stock_code', width: 100, render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c || '—'}</Text> },
    { title: '数量', dataIndex: 'quantity', width: 100, align: 'right' as const, render: (q: number) => <Text style={{ fontFamily: 'monospace' }}>{formatInteger(q)}</Text> },
    { title: '价格', dataIndex: 'price', width: 100, align: 'right' as const, render: (p: number) => <Text style={{ fontFamily: 'monospace' }}>{formatNumber(p)}</Text> },
    { title: '手续费', dataIndex: 'commission', width: 100, align: 'right' as const, render: (c: number) => <Text style={{ fontFamily: 'monospace', color: '#8b949e' }}>{formatNumber(c)}</Text> },
  ];

  const backtestOrderColumns = [
    { title: '提交时间', dataIndex: 'submitted_at', width: 160, render: formatTimestamp },
    { title: '代码', dataIndex: 'stock_code', width: 100, render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c || '—'}</Text> },
    { title: '方向', dataIndex: 'side', width: 80, render: (v: string) => <Tag color={sideColor(v)}>{sideLabel(v)}</Tag> },
    { title: '数量', dataIndex: 'quantity', width: 100, align: 'right' as const, render: (q: number) => <Text style={{ fontFamily: 'monospace' }}>{formatInteger(q)}</Text> },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string, row: BacktestOrder) => <Tag color={v === 'FILLED' ? 'green' : v === 'REJECTED' ? 'red' : v === 'PENDING' ? 'gold' : 'default'}>{settlementSummary(row)?.status ?? orderLabel(v)}</Tag>,
    },
    { title: '成交价', dataIndex: 'filled_price', width: 100, align: 'right' as const, render: (v: number) => formatNumber(v) },
    { title: '成交数', dataIndex: 'filled_qty', width: 100, align: 'right' as const, render: formatInteger },
    { title: '成交时间', dataIndex: 'filled_at', width: 160, render: formatTimestamp },
    { title: '原因与结算', dataIndex: 'reason', width: 320, render: (v: string, row: BacktestOrder) =>
      <div style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{settlementSummary(row)?.text ?? reason(v)}</div> },
  ];

  const positionColumns = [
    { title: '代码', dataIndex: 'stock_code', width: 110, render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c || '—'}</Text> },
    { title: '持仓', dataIndex: 'quantity', width: 110, align: 'right' as const, render: (q: number) => <Text style={{ fontFamily: 'monospace' }}>{formatInteger(q)}</Text> },
    { title: '成本价', dataIndex: 'cost_price', width: 100, align: 'right' as const, render: (v: number) => formatNumber(v) },
    { title: '市价', dataIndex: 'market_price', width: 100, align: 'right' as const, render: (v: number) => formatNumber(v) },
    { title: '市值', dataIndex: 'market_value', width: 130, align: 'right' as const, render: (v: number) => <Text style={{ fontFamily: 'monospace' }}>{formatInteger(v)}</Text> },
    {
      title: '浮盈',
      width: 110,
      align: 'right' as const,
      render: (_: unknown, r: Position) => {
        const costPrice = finiteNumber(r.cost_price);
        const marketPrice = finiteNumber(r.market_price);
        const quantity = finiteNumber(r.quantity);
        if (costPrice === null || marketPrice === null || quantity === null || quantity <= 0) return '—';
        const pnl = (marketPrice - costPrice) * quantity;
        return <MetricValue value={pnl} precision={0} />;
      },
    },
    { title: '日期', dataIndex: 'trade_date', width: 120 },
  ];

  const signalColumns = [
    { title: '代码', dataIndex: 'stock_code', width: 110, render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c || '—'}</Text> },
    { title: '动作', dataIndex: 'action', width: 90, render: (v: string) => <Tag color={sideColor(v)}>{signalLabel(v)}</Tag> },
    { title: '分数', dataIndex: 'score', width: 100, align: 'right' as const, render: (v: number) => formatNumber(v, 4) },
    { title: '来源', dataIndex: 'reason', width: 120, render: reason },
  ];

  const orderColumns = [
    { title: '委托号', dataIndex: 'order_id', render: (id?: number) => id ?? '—' },
    { title: '实成股数', dataIndex: 'filled_qty', render: (qty?: number) => qty ?? '—' },
    { title: '代码', dataIndex: 'stock_code', width: 110, render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c || '—'}</Text> },
    { title: '方向', dataIndex: 'side', width: 80, render: (v: string) => <Tag color={sideColor(v)}>{sideLabel(v)}</Tag> },
    { title: '数量', dataIndex: 'quantity', width: 100, align: 'right' as const, render: formatInteger },
    { title: '价格', dataIndex: 'price', width: 100, align: 'right' as const, render: (v: number) => formatNumber(v) },
    { title: '状态', dataIndex: 'status', width: 110, render: (v: string) => <Tag color={v === 'FILLED' ? 'green' : v === 'REJECTED' ? 'red' : 'default'}>{orderLabel(v)}</Tag> },
    { title: '原因', dataIndex: 'reason', render: reason },
  ];

  const explanationColumns = [
    { title: '交易日', dataIndex: 'trade_date', width: 120 },
    { title: '评估', dataIndex: 'evaluated', width: 90, render: (v: boolean) => <Tag color={v ? 'green' : 'default'}>{v ? '已评估' : '跳过'}</Tag> },
    { title: '触发原因', dataIndex: 'rebalance_reason', width: 150, render: daily },
    { title: '股票池', dataIndex: 'universe_size', width: 90, align: 'right' as const, render: formatInteger },
    { title: '买入信号', width: 100, align: 'right' as const, render: (_: unknown, r: BacktestExplanation) => formatInteger(r.buy_signals?.length ?? 0) },
    { title: '提交订单', width: 100, align: 'right' as const, render: (_: unknown, r: BacktestExplanation) => formatInteger(r.submitted_orders?.length ?? 0) },
    { title: '当日成交', width: 100, align: 'right' as const, render: (_: unknown, r: BacktestExplanation) => formatInteger(r.trades?.length ?? 0) },
    { title: '总资产', width: 130, align: 'right' as const, render: (_: unknown, r: BacktestExplanation) => <Text style={{ fontFamily: 'monospace' }}>{formatInteger(r.portfolio_snapshot?.total_asset)}</Text> },
  ];

  const renderExplanation = (record: BacktestExplanation) => (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
        <Descriptions.Item label="现金">{formatInteger(record.portfolio_snapshot?.cash)}</Descriptions.Item>
        <Descriptions.Item label="市值">{formatInteger(record.portfolio_snapshot?.market_value)}</Descriptions.Item>
        <Descriptions.Item label="总资产">{formatInteger(record.portfolio_snapshot?.total_asset)}</Descriptions.Item>
        <Descriptions.Item label="持仓数">{formatInteger(record.portfolio_snapshot?.position_count)}</Descriptions.Item>
      </Descriptions>
      {record.trades?.map((trade, i) => (
        <div key={i}>当日成交 · {trade.stock_code} {sideLabel(trade.side)} {formatInteger(trade.quantity)} 股</div>
      ))}
      <Table
          scroll={{ x: 'max-content' }}
        title={() => <Text strong>信号（买入 / 卖出 / 排名）</Text>}
        dataSource={[...(record.buy_signals ?? []), ...(record.sell_signals ?? []), ...(record.ranking_signals ?? [])]}
        columns={signalColumns}
        rowKey={(_, index) => `signal-${record.trade_date}-${index}`}
        pagination={false}
        size="small"
        locale={{ emptyText: <Empty description="当日无信号" /> }}
      />
      <Table
          scroll={{ x: 'max-content' }}
        title={() => <Text strong>订单（提交 / 匹配）</Text>}
        dataSource={[...(record.submitted_orders ?? []), ...(record.matched_orders ?? [])]}
        columns={orderColumns}
        rowKey={(_, index) => `order-${record.trade_date}-${index}`}
        pagination={false}
        size="small"
        locale={{ emptyText: <Empty description="当日无订单" /> }}
      />
    </Space>
  );

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/backtests')} style={{ color: '#8b949e' }}>
          返回列表
        </Button>
        <Space>
          {running && !historic && (
            <Button danger size="small" loading={cancelMutation.isPending} onClick={() => cancelMutation.mutate()}>
              取消任务
            </Button>
          )}
          {failed && !historic && !delisted && !fromMcp && job.retryable !== false && !job.requires_new_preview && (
            <Button type="primary" size="small" loading={retryMutation.isPending} onClick={() => retryMutation.mutate()}>
              重试任务
            </Button>
          )}
          <Tag bordered={false} color={jobColor(job.status)} style={{ fontSize: 12 }}>
            {jobLabel(job.status)}
          </Tag>
        </Space>
      </div>

      {done && <ReportComparison key={jobId} id={jobId} />}
      {(running || job.status === 'CREATED') && <Alert type={job.scheduling?.delayed ? 'warning' : 'info'} showIcon message={queueText(job)} />}
      {fromMcp && <Alert type="info" showIcon
        message={settlement[job.quota_status ?? "unknown"] ?? settlement.unknown}
        description={done && !report && !reportError ? '报告尚未就绪，请稍后刷新。' : '关闭客户端不会中断任务，可随时从网站查看。'} />}
      {replay && (
        <Alert showIcon type={replay.status === 'blocked' || replay.status === 'failed' ? 'warning' : 'info'}
          message={replayLabel(replay)}
          description={replayReason(replay)}
          action={replay.source_job_id !== job.id
            ? <Button onClick={() => navigate(`/backtests/${replay.source_job_id}`)}>查看原回测</Button>
            : replay.target_job_id && <Button onClick={() => navigate(`/backtests/${replay.target_job_id}`)}>查看重算任务</Button>}
        />
      )}

      <Card>
        <Space align="center" size={12}>
          <LineChartOutlined style={{ color: '#16c784', fontSize: 18 }} />
          <Title level={5} style={{ margin: 0 }}>回测 #{job.id}</Title>
          <Text style={{ color: '#8b949e', fontSize: 12 }}>
            策略 <a onClick={() => navigate(`/strategies/${job.strategy_id}`)} style={{ color: '#16c784' }}>#{job.strategy_id}</a>
            {' · '}{versionLabel(undefined, job.version_id)}
          </Text>
        </Space>
        <Divider style={{ margin: '16px 0' }} />
        <MobileSection title="回测参数与时间">
        <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
          <Descriptions.Item label="区间">{job.start_date} → {job.end_date}</Descriptions.Item>
          <Descriptions.Item label="基准">{job.benchmark || '沪深300'}</Descriptions.Item>
          <Descriptions.Item label="模型">{executionMode}</Descriptions.Item>
          <Descriptions.Item label="公式口径">{formulaProfileLabel(job.formula_profile)}</Descriptions.Item>
          {job.daily_snapshot_id && <Descriptions.Item label="日线快照">{job.daily_snapshot_id}</Descriptions.Item>}
          {job.account_snapshot_id && <Descriptions.Item label="账户快照">{job.account_snapshot_id}</Descriptions.Item>}
          {(job.filter_mode || /\bFILTER\s*\(/i.test(job.formula || '')) && (
            <Descriptions.Item label="信号过滤"><FilterNote mode={job.filter_mode} start={job.filter_start} /></Descriptions.Item>
          )}
          {job.settlement_version === 'cash_v1' && <Descriptions.Item label="结算规则">先卖后买 · 最多持有 {job.max_position_count} 只 · 按可用资金整手缩量</Descriptions.Item>}
          <Descriptions.Item label="初始资金">{job.initial_capital?.toLocaleString() ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="创建">{job.created_at ? dayjs.unix(job.created_at).format('YYYY-MM-DD HH:mm') : '—'}</Descriptions.Item>
        </Descriptions>
        </MobileSection>
        {running && !historic && (
          <div style={{ marginTop: 16 }}>
            <Progress percent={progress} status="active" strokeColor="#16c784" />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {phaseText(job)}。页面每 3 秒自动刷新。
            </Text>
          </div>
        )}
      </Card>

      {done && reportError && <Alert type="warning" showIcon message="报告数据不可用"
        description="请核对任务编号和报告状态。缺失指标无法用于比较。"
        action={<Button onClick={() => reloadReport()}>重新查询</Button>} />}
      {done && report && !reportError ? (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Row gutter={[12, 12]}>
            <Col xs={12} md={6}><MetricCard title="累计收益" value={report.total_return * 100} precision={2} suffix="%" valueColor={report.total_return >= 0 ? '#16c784' : '#ea3943'} /></Col>
            <Col xs={12} md={6}><MetricCard title="线性年化收益率" value={report.annual_return * 100} precision={2} suffix="%" valueColor={report.annual_return >= 0 ? '#16c784' : '#ea3943'} /></Col>
            <Col xs={12} md={6}><MetricCard title="夏普比率" value={report.sharpe_ratio} precision={2} valueColor={report.sharpe_ratio >= 1 ? '#16c784' : '#e6edf3'} /></Col>
            <Col xs={12} md={6}><MetricCard title="最大回撤" value={report.max_drawdown * 100} precision={2} suffix="%" valueColor="#ea3943" /></Col>
            <Col xs={12} md={6}>{report.cycle_metrics?.sell_count === 0
              ? <Card className="metric-card" size="small"><Text type="secondary">成交价差胜率</Text><div>不可用（无卖出成交）</div></Card>
              : <MetricCard title="成交价差胜率" value={report.win_rate * 100} precision={2} suffix="%" />}</Col>
            <Col xs={12} md={6}><MetricCard title="波动率" value={report.volatility * 100} precision={2} suffix="%" /></Col>
          </Row>
          <Card title="复合增长与周期归因">
            <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="复合年化收益率 CAGR">
                {report.cagr == null ? '不可用（期间或资产数据不足）' : (report.cagr * 100).toFixed(2) + '%'}
                {report.years != null && report.years > 0 && (' · ' + report.years.toFixed(2) + ' 年' + (report.years < 1 ? '（短期外推）' : ''))}
              </Descriptions.Item>
              {([['cycle_win_rate','完整持仓周期净胜率'],['mean_win','平均盈利（元）'],['mean_loss','平均亏损绝对值（元）'],['payoff_ratio','盈亏比'],['profit_factor','Profit Factor']] as const).map(([key,label]) => {
                const value = report.cycle_metrics?.[key];
                return <Descriptions.Item key={key} label={label}>{value == null ? '不可用（缺少样本或有效分母）' : key === 'cycle_win_rate' ? (value * 100).toFixed(2) + '%' : value.toFixed(2)}</Descriptions.Item>;
              })}
            </Descriptions>
            <Text type="secondary">线性年化按交易日折算，CAGR 按自然年复利计算。价差胜率按卖出价高于平均买价统计（{report.cycle_metrics?.sell_count ?? '—'} 笔）。周期净胜率按清仓后扣费盈利统计（{report.cycle_metrics?.closed_cycles ?? '—'} 个完整周期），未平仓与非卖出移除不计入。</Text>
          </Card>
          <Card title={<Text strong>净值曲线</Text>}>
            {report.equity_curve?.length ? (
              <EquityChart points={report.equity_curve} height={280} />
            ) : (
              <Empty description="暂无净值曲线" />
            )}
          </Card>
        </Space>
      ) : (
        !done && (
          <Card>
            {job.status === 'FAILED' ? (
              <Alert
                type="error"
                showIcon
                message="回测失败"
                description={failureText(job)}
                action={delisted ? undefined : job.requires_new_preview && job.strategy_id && job.version_id
                  ? <Button href={previewLink(job)}>重新预检</Button>
                  : !fromMcp && job.retryable !== false && <Button size="small" type="primary" loading={retryMutation.isPending} onClick={() => retryMutation.mutate()}>重试</Button>}
                style={{ margin: '16px 0' }}
              />
            ) : job.status === 'CANCELLED' ? (
              <Alert
                type="warning"
                showIcon
                message="回测已取消"
                description={failureText(job)}
                action={!delisted && !fromMcp && <Button size="small" type="primary" loading={retryMutation.isPending} onClick={() => retryMutation.mutate()}>重试</Button>}
                style={{ margin: '16px 0' }}
              />
            ) : (
              <Empty description={job.status === 'RUNNING' ? '回测运行中，自动刷新中…' :
                running || job.status === 'CREATED' ? '等待执行…' : '暂无报告'} style={{ padding: 32 }} />
            )}
          </Card>
        )
      )}

      {done && (
        <Card styles={{ body: { padding: '8px 0 0' } }}>
          <Tabs
            defaultActiveKey="trades"
            items={[
              {
                key: 'trades',
                label: `交易记录 (${tradesPage?.items.length ?? 0})`,
                children: (
                  <Table
          scroll={{ x: 'max-content' }}
                    dataSource={tradesPage?.items ?? []}
                    columns={tradeColumns}
                    rowKey={(r: Trade) => `${r.id}-${r.stock_code}`}
                    pagination={{ pageSize: 10, size: 'small' }}
                    size="small"
                    locale={{ emptyText: <Empty description="暂无交易" /> }}
                  />
                ),
              },
              {
                key: 'orders',
                label: `订单流水 (${orderItems.length}${orders.hasNextPage ? '+' : ''})`,
                children: (
                  <Table
          scroll={{ x: 'max-content' }}
                    dataSource={orderItems}
                    footer={orders.isError || orders.hasNextPage ? () => (
                      <Button loading={orders.isFetching} onClick={() => orders.isError && !orders.data ? orders.refetch() : orders.fetchNextPage()}>
                        {orders.isError ? '读取失败，重试' : '加载更多订单'}
                      </Button>
                    ) : undefined}
                    columns={backtestOrderColumns}
                    rowKey={(r: BacktestOrder) => `${r.id}-${r.stock_code}`}
                    pagination={{ pageSize: 10, size: 'small' }}
                    size="small"
                    locale={{ emptyText: <Empty description="暂无订单" /> }}
                  />
                ),
              },
              {
                key: 'positions',
                label: `期末持仓 (${positions?.length ?? 0})`,
                children: (
                  <Table
          scroll={{ x: 'max-content' }}
                    dataSource={positions ?? []}
                    columns={positionColumns}
                    rowKey={(r: Position) => `${r.job_id}-${r.trade_date}-${r.stock_code}`}
                    pagination={false}
                    size="small"
                    locale={{ emptyText: <Empty description="暂无持仓" /> }}
                  />
                ),
              },
              {
                key: 'explanations',
                label: `解释日志 (${explanations?.length ?? 0})`,
                children: (
                  <Table
          scroll={{ x: 'max-content' }}
                    dataSource={explanations ?? []}
                    columns={explanationColumns}
                    rowKey={(r: BacktestExplanation) => `${r.job_id}-${r.trade_date}`}
                    expandable={{ expandedRowRender: renderExplanation }}
                    pagination={{ pageSize: 12, size: 'small' }}
                    size="small"
                    locale={{ emptyText: <Empty description="暂无解释日志" /> }}
                  />
                ),
              },
            ]}
          />
        </Card>
      )}
    </Space>
  );
}

function ReportComparison({ id }: { id: number }) {
  const [candidate, select] = useState<number>();
  const [expectedChanges, setChanges] = useState<string[]>([]);
  const reports = useQuery({ queryKey: ['comparison-options', id], queryFn: () => backtestApi.list({ limit: 100 }) });
  const query = useQuery({
    queryKey: ['comparison', id, candidate, expectedChanges],
    enabled: !!candidate,
    queryFn: () => backtestApi.compare(id, candidate!, expectedChanges),
  });
  const result = query.data;
  const labels = {full: '完全可比', conditional: '条件可比', incomparable: '不可比'};
  const rules = ['formula_text','ranking_rule','buy_rule','sell_rule','position_rule','rebalance_rule','risk_rule','trading_plan','decision_policy'];
  return <Card size="small" title="以本报告为基准对比" style={{ marginBottom: 16 }}>
    <Space wrap>
      <Select placeholder="选择已完成的回测" allowClear style={{width:230}} loading={reports.isLoading}
        onChange={select} value={candidate} options={reports.data?.items.filter(j => j.status === 'COMPLETED' && j.id !== id)
          .map(j => ({value:j.id,label:'#'+j.id+' '+j.name}))} />
      <Select mode="multiple" placeholder="声明预期变动的规则" style={{minWidth:260}}
        options={rules.map(value=>({value,label:value}))} value={expectedChanges} onChange={setChanges}/>
    </Space>
    {query.isError && <Alert type="warning" message="暂时无法核对两份报告" />}
    {candidate && result && <Alert type={result.level === 'full' ? 'success' : 'warning'}
      message={labels[result.level]} description={[
        result.changed?.length ? '规则变化 '+result.changed.join('、') : '',
        result.reasons?.map(key => [key,result.remediation?.[key]].filter(Boolean).join(' · ')).join('、'),
        result.level==='full' && result.delta_pp != null ? '累计收益差 '+result.delta_pp.toFixed(4)+' 个百分点' :
          '不能严格归因。请在 MCP 中按原参数统一预热后重新批量预检。',
      ].filter(Boolean).join(' · ')} />}
    {candidate && result && result.level !== 'full' && (
      <Typography.Paragraph copyable={{text:
        '请读取本人回测 #' + id + ' 与 #' + candidate + ' 的报告，逐项复核原策略版本、日期、证券池与费用。缺失参数先列明，禁止猜测。参数齐备时用 backtest_batch_preview 在同一批次统一预热，仅预检并展示差异，等待确认。'
      }} style={{marginTop:12}}>复制统一预热预检指令</Typography.Paragraph>
    )}
  </Card>;
}
