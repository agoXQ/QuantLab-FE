import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Select, Skeleton, Space, Table, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { researchApi, type SignalObservation, type SignalSummary } from '@/api/research';
import { stockQuotePath } from '@/utils/stocks';

const percent = (value: number | null) => value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(2) + '%';

export default function StrategySignals({ strategy, owner, version, screenVersion, initialBatch }: {
  strategy: number; owner: number; version?: number; screenVersion?: number; initialBatch?: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [batch, setBatch] = useState<number | undefined>(initialBatch);
  const [horizon, setHorizon] = useState(5);
  useEffect(() => {
    if (initialBatch) panel.current?.scrollIntoView({ block: 'start' });
  }, [initialBatch]);
  const batches = useQuery({
    queryKey: ['strategy-signals', owner, strategy, 'batches', version],
    queryFn: () => researchApi.signalBatches(strategy, version),
  });
  const results = useQuery({
    queryKey: ['strategy-signals', owner, strategy, 'results', version, batch],
    queryFn: () => researchApi.signalResults(strategy, version, batch),
    enabled: !!batch || !!batches.data?.items.length,
  });
  const selected = batches.data?.items.find((item) => item.id === batch);
  const options = [
    { value: 0, label: '最近 20 个批次' },
    ...batches.data?.items.map((item) => ({ value: item.id, label: item.trade_date + ' · ' + item.item_count + ' 只' })) ?? [],
  ];
  return <div ref={panel} id="signal-tracking" style={{ minWidth: 0, scrollMarginTop: 20 }}>
    <Card title="信号跟踪" extra={screenVersion ? <Link to={'/formulas/screener?strategy_id=' + strategy + '&version_id=' + screenVersion}>
      去选股
    </Link> : undefined}>
      <Space direction="vertical" size={14} style={{ display: 'flex' }}>
        <Typography.Text type="secondary">
          记录每次选股产生的信号，从信号日之后第一根有行情的日线开盘价起算。上涨率以已有收益的样本为分母，不含交易成本。
        </Typography.Text>
        {batches.isError ? <Alert type="error" showIcon title="信号批次加载失败" action={<Button onClick={() => batches.refetch()}>重试</Button>} />
          : batches.isPending ? <Skeleton active paragraph={{ rows: 2 }} />
            : !batches.data?.items.length && !batch ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有选股批次">
              {screenVersion && <Link to={'/formulas/screener?strategy_id=' + strategy + '&version_id=' + screenVersion}>运行一次选股并保存</Link>}
            </Empty> : <>
              <Space wrap>
                <Select aria-label="信号批次" value={batch ?? 0} options={options} style={{ minWidth: 190 }}
                  onChange={(value) => setBatch(value || undefined)} />
                {selected && <Typography.Text type="secondary">候选 {selected.universe_size} 只 · 命中 {selected.item_count} 只</Typography.Text>}
                {results.data?.as_of && <Typography.Text type="secondary">行情截至 {results.data.as_of}</Typography.Text>}
              </Space>
              {results.isError ? <Alert type="error" showIcon title="后续表现加载失败" action={<Button onClick={() => results.refetch()}>重试</Button>} />
                : results.isPending ? <Skeleton active paragraph={{ rows: 3 }} /> : <>
                  {results.data?.batch_count === 0 ? <Empty description="此版本下没有该批次" /> : <Table<SignalSummary>
                    size="small" rowKey="horizon" pagination={false} scroll={{ x: 620 }} dataSource={results.data?.summary}
                    columns={[
                      { title: '观察周期', render: (_, row) => row.horizon + ' 个交易日' },
                      { title: '上涨率', align: 'right', render: (_, row) => row.evaluated ? (100 * row.positive / row.evaluated).toFixed(1) + '%' : '—' },
                      { title: '平均收益', align: 'right', render: (_, row) => percent(row.average) },
                      { title: '收益中位数', align: 'right', render: (_, row) => percent(row.median) },
                      { title: '已有收益 / 样本', align: 'right', render: (_, row) => row.evaluated + ' / ' + row.samples },
                      { title: '观察中 / 缺行情', align: 'right', render: (_, row) => row.pending + ' / ' + row.unavailable },
                    ]} />}
                  {!!batch && !!results.data?.items.length && <>
                    <Select aria-label="个股观察周期" value={horizon} onChange={setHorizon}
                      options={[1, 5, 10, 20].map((value) => ({ label: value + ' 个交易日', value }))} style={{ width: 148 }} />
                    <Table<SignalObservation> size="small" rowKey="stock_code" pagination={{ pageSize: 10 }} scroll={{ x: 620 }}
                      dataSource={results.data.items.filter((item) => item.horizon === horizon)} columns={[
                        { title: '选股顺位', dataIndex: 'rank' },
                        { title: '股票', render: (_, row) => <Link to={stockQuotePath(row.stock_code, selected?.trade_date)}>
                          {row.stock_name || row.stock_code} <Typography.Text type="secondary">{row.stock_code}</Typography.Text>
                        </Link> },
                        { title: '入场日', render: (_, row) => row.entry_date ?? '—' },
                        { title: '观察截止日', render: (_, row) => row.end_date ?? '—' },
                        { title: '后续涨跌', align: 'right', render: (_, row) => row.status === 'ready' ? percent(row.return_pct)
                          : row.status === 'pending' ? '观察中' : '行情待补齐' },
                      ]} />
                  </>}
                </>}
            </>}
      </Space>
    </Card>
  </div>;
}
