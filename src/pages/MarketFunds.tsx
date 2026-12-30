import LoadState, { RefreshNotice } from '@/components/LoadState';
import { queryDisplay } from '@/utils/queryDisplay';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Empty, Segmented, Skeleton, Table } from 'antd';
import { Link, useLocation } from 'react-router-dom';
import { marketDashboardApi, type FundDashboard, type FundRank, type FundRankingRequest } from '@/api/marketDashboard';
import { ApiError } from '@/api/client';
import type { MarketPageProps } from './MarketCenter';
import { stockQuotePath } from '@/utils/stocks';

const groups = { 行业: 'industry', 概念: 'concept', 地域: 'region', 个股: 'stock' } as const;
const groupOptions = Object.keys(groups) as Array<keyof typeof groups>;
const directions = { inflow: '净流入', outflow: '净流出' } as const;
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

function FundRanking({ date, kind, direction }: {
  date: string;
  kind: keyof typeof groups;
  direction: FundRankingRequest['direction'];
}) {
  const { pathname, search } = useLocation();
  const returnPath = pathname + search;
  const [page, setPage] = useState(1);
  const category = groups[kind];
  const params = { date, category, direction, page };
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['market-fund-rankings', params],
    queryFn: () => marketDashboardApi.fundRankings(params),
    staleTime: 60_000,
    retry: (count, error) => count < 1 && error instanceof ApiError && (!error.status || error.status >= 500),
  });
  const { data } = query;
  const title = `${kind}${directions[direction]}榜`;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const beyondLast = query.isSuccess && page > pages;
  useEffect(() => {
    if (!beyondLast) return;
    // A refresh reduced the total. A cached earlier page may still have the old count.
    client.removeQueries({ queryKey: ['market-fund-rankings', { date, category, direction }], type: 'inactive' });
    setPage(pages);
  }, [beyondLast, pages, client, date, category, direction]);

  const display = queryDisplay(query, !!data?.items.length);
  if (display === 'failed') return <section className="market-panel">
    <header><h2>{title}</h2></header>
    <Alert type="error" showIcon title={`第 ${page} 页加载失败`} action={
      <Button size="small" onClick={() => query.refetch()}>重试</Button>
    } />
    {page > 1 && <div className="market-rank-pager">
      <Button size="small" onClick={() => setPage(page - 1)}>上一页</Button>
    </div>}
  </section>;
  if (!data || beyondLast || display === 'loading' || display === 'paused') return <section className="market-panel">
    <header><h2>{title}</h2><span className="market-muted" role="status">{display === 'paused' ? '等待网络恢复' : `正在加载第 ${page} 页`}</span></header>
    <Skeleton active title={false} paragraph={{ rows: 10 }} />
  </section>;

  const complete = data.status === 'complete';
  return <section className="market-panel">
    <header>
      <h2>{title}</h2>
      {(complete || data.total > 0) && <span className="market-muted">共 {data.total} 条</span>}
    </header>
    <RefreshNotice query={query} />
    {!complete && data.total > 0 && <span className="market-muted">显示该交易日上次同步的数据</span>}
    <Table<FundRank> size="small" tableLayout="fixed" rowKey="code" dataSource={data.items} pagination={false}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={complete ? `当日无${directions[direction]}记录` : '当日资金数据尚未同步'} /> }}
      columns={[
        { title: kind === '个股' ? '股票' : '板块', key: 'name', render: (_, row) => <Link
          to={kind === '个股'
            ? stockQuotePath(row.code.split('.')[0], date)
            : `/markets/sectors/${encodeURIComponent(row.code)}?date=${date}`}
          state={kind === '个股' ? { stockQuoteReturn: returnPath } : { sectorReturn: returnPath }}>
          <strong>{row.name}</strong>
        </Link> },
        { title: '涨跌幅', align: 'right', responsive: ['sm'], width: 86, key: 'change',
          render: (_, row) => <span className={`market-change ${tone(row.pct_chg)}`}>{row.pct_chg == null ? '—' : signed(row.pct_chg) + '%'}</span> },
        { title: '主力净额（元）', align: 'right', width: 128, key: 'net',
          render: (_, row) => <span className={`market-change ${tone(row.net_amount)}`}>{toHundredMillion(row.net_amount)}</span> },
      ]} />
    {pages > 1 && <div className="market-rank-pager" role="group" aria-label={`${title}分页`}>
      <Button size="small" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
      <span className="market-muted" aria-live="polite">{page} / {pages}</span>
      <Button size="small" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</Button>
    </div>}
  </section>;
}

export default function MarketFunds({ date, onDate, renderPage }: MarketPageProps & { onDate: (date: string) => void }) {
  const [kind, setKind] = useState<keyof typeof groups>('行业');
  const query = useQuery({ queryKey: ['market-funds', date], queryFn: () => marketDashboardApi.funds(date), staleTime: 60_000 });
  const data = query.data;
  const market = data?.market;
  const tradeDate = data?.date;
  return renderPage(tradeDate, <LoadState query={query} hasContent={!!market} label="资金数据">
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
      <Segmented aria-label="资金排行分类" options={groupOptions} value={kind} onChange={setKind} />
    </div>
    <div className="fund-rank-grid">
      {tradeDate ? (['inflow', 'outflow'] as const).map(direction =>
        <FundRanking key={`${tradeDate}-${kind}-${direction}`} date={tradeDate} kind={kind} direction={direction} />
      ) : <span className="market-muted">当日资金数据尚未同步</span>}
    </div>
  </LoadState>);
}
