import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Empty, Segmented, Skeleton, Table } from 'antd';
import { Link, useLocation } from 'react-router-dom';
import { marketDashboardApi, type FundDashboard, type FundRank } from '@/api/marketDashboard';
import { stockQuotePath } from '@/utils/stocks';

const groups = ['行业', '概念', '地域', '个股'] as const;
const decimal = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0 ? '+' : '') + decimal.format(n);
const toHundredMillion = (n?: number | null) => n == null ? '—' : signed(n / 100_000_000) + ' 亿';
const tone = (n?: number | null) => n == null || n === 0 ? 'neutral' : n > 0 ? 'up' : 'down';

function MarketTrend({ rows, date, onDate }: { rows: FundDashboard['trend']; date?: string | null; onDate: (date: string) => void }) {
  const maxAmount = Math.max(1, ...rows.map(row => Math.abs(row.net_amount ?? 0)));
  return <section className="market-panel">
    <header><h2>近 20 个交易日主力净额</h2><span className="market-muted">选择交易日查看详情</span></header>
    {rows.some(row => row.net_amount != null) ? <>
      <div className="fund-trend-frame">
        <div className="fund-trend-axis" aria-hidden="true">
          <span>{toHundredMillion(maxAmount)}</span><span>0</span><span>{toHundredMillion(-maxAmount)}</span>
        </div>
        <div className="fund-trend" role="group" aria-label="大盘主力净额趋势">
        {rows.map(row => <button type="button" key={row.trade_date}
          className={`fund-trend-day ${tone(row.net_amount)}`}
          aria-current={row.trade_date === date ? 'date' : undefined}
          aria-label={`${row.trade_date}，${row.net_amount == null ? '暂无数据' : toHundredMillion(row.net_amount) + '元'}`}
          title={`${row.trade_date} · ${toHundredMillion(row.net_amount)}`}
          onClick={() => onDate(row.trade_date)}>
          <span className="fund-trend-bar" style={{ height: `${Math.max(2, Math.abs(row.net_amount ?? 0) / maxAmount * 48)}%` }} />
        </button>)}
        </div>
      </div>
      <div className="market-trend-range fund-trend-range"><span>{rows[0]?.trade_date}</span><span>{rows.at(-1)?.trade_date}</span></div>
    </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这段时间暂无已同步的主力净额" />}
  </section>;
}

export default function MarketFunds({ date, onDate }: { date?: string; onDate: (date: string) => void }) {
  const location = useLocation();
  const [kind, setKind] = useState<typeof groups[number]>('行业');
  const query = useQuery({ queryKey: ['market-funds', date], queryFn: () => marketDashboardApi.funds(date), staleTime: 60_000 });
  const data = query.data;
  if (query.isPending) return <section className="market-panel"><Skeleton active paragraph={{ rows: 7 }} /></section>;
  if (query.isError) return <Alert type="error" showIcon title="资金数据加载失败" action={<Button onClick={() => query.refetch()}>重试</Button>} />;
  const market = data?.market;
  const group = data?.groups.find(item => kind === '个股' ? item.scope === 'moneyflow_dc' : item.category === kind);
  const ranks = (rows: FundRank[], direction: '净流入' | '净流出') => <section className="market-panel">
    <header><h2>{kind}{direction}榜</h2><span className="market-muted">前 12</span></header>
    <Table size="small" tableLayout="fixed" rowKey="code" dataSource={rows} pagination={false}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={group?.status === 'complete' ? `当日无${direction}记录` : '当日资金数据尚未同步'} /> }}
      columns={[
        { title: kind === '个股' ? '股票' : '板块', key: 'name', render: (_, row) => <Link
          to={kind === '个股'
            ? stockQuotePath(row.code.split('.')[0], data?.date ?? undefined)
            : `/markets/sectors/${encodeURIComponent(row.code)}${data?.date ? `?date=${data.date}` : ''}`}
          state={kind === '个股' ? { stockQuoteReturn: location.pathname + location.search } : { sectorReturn: location.pathname + location.search }}>
          <strong>{row.name}</strong>
        </Link> },
        { title: '涨跌幅', align: 'right', responsive: ['sm'], width: 86, key: 'change',
          render: (_, row) => <span className={`market-change ${tone(row.pct_chg)}`}>{row.pct_chg == null ? '—' : signed(row.pct_chg) + '%'}</span> },
        { title: '主力净额（元）', align: 'right', width: 128, key: 'net',
          render: (_, row) => <span className={`market-change ${tone(row.net_amount)}`}>{toHundredMillion(row.net_amount)}</span> },
      ]} />
  </section>;

  return <>
    <section className="market-panel fund-summary">
      <header><h2>大盘主力资金</h2><span className="market-muted">{data?.date ? `${data.date} 收盘` : '暂无已同步交易日'}</span></header>
      {market ? <>
        {data.status !== 'complete' && <Alert type="warning" showIcon title="最近一次刷新未完成，显示该交易日上次同步的数据。" />}
        <div className="fund-main-total">
          <span className="market-muted">主力净流入</span>
          <strong className={`market-change ${tone(market.net_amount)}`}>{toHundredMillion(market.net_amount)}元</strong>
          <span className="market-muted">净流入占比 {market.net_amount_rate == null ? '—' : signed(market.net_amount_rate) + '%'}</span>
        </div>
        <div className="fund-orders">
          {([
            ['超大单', market.super_large_net], ['大单', market.large_net], ['中单', market.medium_net], ['小单', market.small_net],
          ] as const).map(([label, amount]) => <div key={label}>
            <span className="market-muted">{label}净额</span>
            <strong className={`market-change ${tone(amount)}`}>{toHundredMillion(amount)}{amount != null && '元'}</strong>
          </div>)}
        </div>
      </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该交易日暂无大盘资金数据" />}
    </section>
    <MarketTrend rows={data?.trend ?? []} date={data?.date} onDate={onDate} />
    <div className="fund-rank-controls">
      <Segmented aria-label="资金排行分类" options={[...groups]} value={kind} onChange={setKind} />
      {group?.status !== 'complete' && !!(group?.inflow.length || group?.outflow.length) &&
        <span className="market-muted">显示该交易日上次同步的数据</span>}
    </div>
    <div className="fund-rank-grid">
      {ranks(group?.inflow ?? [], '净流入')}
      {ranks(group?.outflow ?? [], '净流出')}
    </div>
  </>;
}
