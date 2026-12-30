/// <reference types="vite/client" />
import LoadState, { RefreshNotice } from '@/components/LoadState';
import MarketBreadth from "@/components/MarketBreadth";
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Empty, Input, Popconfirm, Select, Table } from 'antd';
import { Link, Navigate, NavLink, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { marketDashboardApi, type ETFQuote, type Overview, type Quote, type SectorQuote } from '@/api/marketDashboard';
import MarketHeatmap from '@/components/MarketHeatmap';
import MarketFunds from './MarketFunds';
import { useAccountWatchlist, useWatchlist } from '@/store/watchlist';
import type { WatchPosition } from '@/api/research';
import { useTokenStore } from '@/store/auth';
import { useLoginPath } from '@/utils/loginRedirect';
import { marketOrigin, stockQuotePath } from '@/utils/stocks';
import './marketCenter.css';
import './marketNumberFit.css';

type View = 'overview' | 'turnover' | 'funds' | 'sectors' | 'sector' | 'watchlist' | 'etfs' | 'etf';
export type MarketPageProps = {
  date?: string;
  renderPage: (snapshotDate: string | null | undefined, content: ReactNode) => ReactNode;
};

const navigation = [
  ['/markets', '市场全景'],
  ['/markets/funds', '资金流向'],
  ['/markets/sectors', '板块轮动'],
  ['/markets?ranking=turnover', '成交额榜'],
  ['/markets/watchlist', '自选监控'],
  ['/markets/etfs', 'ETF 雷达'],
  ['/markets/stocks', '所有股票'],
] as const;
const indices: Record<string, string> = {
  '000001.SH': '上证指数', '000300.SH': '沪深 300', '399001.SZ': '深证成指', '399006.SZ': '创业板指',
};
const decimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const integer = new Intl.NumberFormat('zh-CN');
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const format = (value?: number | null, printer = decimal) => value == null ? '—' : printer.format(value);
const unit = (value: number | null | undefined, label: string) => value == null ? '—' : compact.format(value) + label;

function Change({ value }: { value?: number | null }) {
  const tone = value == null || value === 0 ? 'neutral' : value > 0 ? 'up' : 'down';
  return <span className={`market-change ${tone}`}>{value == null ? '—' : `${value > 0 ? '+' : ''}${decimal.format(value)}%`}</span>;
}

function datedPath(path: string, date?: string | null) {
  return date ? `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams({ date })}` : path;
}

function Panel({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return <section className="market-panel"><header><h2>{title}</h2>{extra}</header>{children}</section>;
}

function StockLink({ quote, date }: { quote: Pick<Quote, 'name' | 'code'>; date?: string | null }) {
  const { pathname, search, state } = useLocation();
  return <Link className="market-instrument" to={stockQuotePath(quote.code.split('.')[0], date ?? undefined)}
    state={marketOrigin(pathname, search, state)}>
    <strong>{quote.name}</strong><small>{quote.code}</small>
  </Link>;
}

type WatchRow = Quote & { position?: WatchPosition };
function StockTable({ items, date, remove, track = false, horizon = 10 }: {
  items: WatchRow[]; date?: string | null; remove?: (code: string) => Promise<void>; track?: boolean; horizon?: number;
}) {
  return <Table size="small" rowKey="code" dataSource={items} scroll={{ x: track ? 1020 : remove ? 780 : 560 }}
    pagination={items.length > 12 ? { pageSize: 12, showSizeChanger: false } : false}
    locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该交易日暂无报价" /> }}
    columns={[
      { title: '股票', key: 'stock', render: (_, row) => <StockLink quote={row} date={date} /> },
      ...(track ? [
        { title: '加入后涨跌', align: 'right' as const, key: 'since-added', render: (_: unknown, row: WatchRow) => {
          const position = row.position;
          if (position?.status === 'ready') return <div><Change value={position.return_pct} /><small className="market-watch-basis">
            基准 {position.basis_date} · {format(position.basis_price)} 元
          </small></div>;
          if (position?.status === 'unknown') return <small>加入时间未知</small>;
          if (position?.status === 'unavailable') return <small>行情待补齐</small>;
          return <small>等待首个收盘</small>;
        } },
        { title: '最高 / 最低收益', key: 'range', render: (_: unknown, row: WatchRow) => <div className="market-watch-range">
          <Change value={row.position?.max_return_pct} /><Change value={row.position?.min_return_pct} />
        </div> },
        { title: `${horizon} 日收益`, key: 'horizon', render: (_: unknown, row: WatchRow) => {
          const position = row.position;
          if (position?.horizon_return_pct != null) return <Change value={position.horizon_return_pct} />;
          if (position?.observed_sessions != null) return <small>{position.observed_sessions}/{horizon} 日</small>;
          return <span>—</span>;
        } },
        { title: '加入日期', key: 'added-at', responsive: ['md' as const], render: (_: unknown, row: WatchRow) =>
          row.position?.added_at ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date(row.position.added_at)) : '—' },
      ] : []),
      { title: '收盘（元）', align: 'right', render: (_, row) => format(row.close) },
      { title: '涨跌幅', align: 'right', sorter: (a, b) => (a.pct_chg ?? -Infinity) - (b.pct_chg ?? -Infinity), render: (_, row) => <Change value={row.pct_chg} /> },
      { title: '成交额', align: 'right', render: (_, row) => unit(row.amount, '元') },
      { title: '换手率', align: 'right', render: (_, row) => row.turnover_rate == null ? '—' : `${format(row.turnover_rate)}%` },
      ...(remove ? [
        { title: '管理', key: 'remove', render: (_: unknown, row: WatchRow) => <Popconfirm
          title="移出自选？" description="重新加入时会从新的日期开始跟踪。" okText="确认移出" cancelText="取消"
          onConfirm={() => remove(row.code.split('.')[0])}><Button size="small" type="text">移出</Button></Popconfirm> },
      ] : []),
    ]} />;
}

function SnapshotStamp({ date, updated }: { date?: string | null; updated?: string | null }) {
  const formatted = updated && new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', month: '2-digit', day: '2-digit', hour12: false,
  }).format(new Date(updated));
  return <span className="market-muted">{date ? `${date} 收盘` : '暂无已同步交易日'}{formatted && ` · 更新于 ${formatted}`}</span>;
}

function Breadth({ breadth }: { breadth: NonNullable<Overview['breadth']> }) {
  const groups = [
    { label: '上涨', count: breadth.up_count, tone: 'up' },
    { label: '平盘', count: breadth.flat_count, tone: 'neutral' },
    { label: '下跌', count: breadth.down_count, tone: 'down' },
    { label: '缺涨跌幅', count: breadth.unclassified_count, tone: 'unknown' },
  ].filter(({ count, tone }) => count > 0 || tone !== 'unknown');
  return <>
    <div className="market-breadth" aria-hidden="true">{groups.filter(({ count }) => count > 0).map(({ tone, count }) =>
      <span key={tone} className={tone} style={{ flexGrow: count }} />)}</div>
    <div className="market-breadth-labels">{groups.map(({ label, count, tone }) =>
      <span className={tone} key={label}>{label}<strong>{integer.format(count)}</strong></span>)}</div>
  </>;
}

const turnoverApiPageSize = 20;
const overviewRankSize = 10;

function RankingPager({ label, page, total, onPage }: { label: string; page: number; total: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / overviewRankSize));
  return <div className="market-rank-pager" role="group" aria-label={label}>
    <Button size="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>上一页</Button>
    <span className="market-muted">{page} / {last}</span>
    <Button size="small" disabled={page >= last} onClick={() => onPage(page + 1)}>下一页</Button>
  </div>;
}

function FitNumber({ className, value }: { className?: string; value: string }) {
  const width = Array.from(value).reduce((total, character) => total + (/[\d.,—+-]/.test(character) ? 0.68 : 1), 0.15);
  return <strong className={className ? `market-fit-number ${className}` : 'market-fit-number'}
    style={{ '--market-number-width': width } as CSSProperties}>{value}</strong>;
}

function OverviewTurnover({ date, page, onPage }: { date: string; page: number; onPage: (page: number) => void }) {
  const start = (page - 1) * overviewRankSize;
  const apiPage = Math.floor(start / turnoverApiPageSize) + 1;
  const offset = start % turnoverApiPageSize;
  const query = useQuery({ queryKey: ['market-turnover', date, apiPage], queryFn: () => marketDashboardApi.turnover(date, apiPage) });
  const data = query.data;
  const items = data?.items.slice(offset, offset + overviewRankSize) ?? [];
  return <Panel title="成交额排行榜" extra={<Link to={datedPath('/markets?ranking=turnover', date)}>完整榜单</Link>}>
    <LoadState query={query} hasContent={!!items.length}>
      {items.length > 0 ? <div className="market-mini-list market-overview-turnover">
        {items.map((quote, i) => <div key={quote.code}>
          <span className="market-muted">{start + i + 1}</span>
          <StockLink quote={quote} date={date} /><span>{unit(quote.amount, '元')}</span><Change value={quote.pct_chg} />
        </div>)}
      </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={data?.total ? '这一页没有数据，请切换页码' : '该交易日暂无成交额排行'} />}
      {data && data.total > overviewRankSize && <div className="market-overview-pagination">
        <span className="market-muted">共 {integer.format(data.total)} 只</span>
        <RankingPager label="成交额排行榜分页" page={page} total={data.total} onPage={onPage} />
      </div>}
    </LoadState>
  </Panel>;
}

function MarketOverview({ date, renderPage, page, onPage, sectorPage, onSectorPage }: MarketPageProps & {
  page: number;
  onPage: (page: number) => void;
  sectorPage: number;
  onSectorPage: (page: number) => void;
}) {
  const query = useQuery({ queryKey: ['market-overview', date], queryFn: () => marketDashboardApi.overview(date) });
  const data = query.data;
  const snapshotDate = data?.date ?? undefined;
  const sectors = useQuery({ queryKey: ['market-sectors', snapshotDate], queryFn: () => marketDashboardApi.sectors(snapshotDate), enabled: !!data?.breadth && !!snapshotDate });
  const leaders = sectors.data?.items.filter((item) => (item.pct_chg ?? 0) > 0) ?? [];
  const lastSectorPage = Math.max(1, Math.ceil(leaders.length / overviewRankSize));
  const shownSectorPage = Math.min(sectorPage, lastSectorPage);
  const sectorStart = (shownSectorPage - 1) * overviewRankSize;
  return renderPage(snapshotDate, <LoadState query={query} hasContent={!!data?.breadth}>
    {!data?.breadth ? <Panel title="收盘快照"><SnapshotStamp date={data?.date} /><Empty description="该交易日暂无市场快照" /></Panel> : <>
      {data.status === 'stale' && <Alert type="warning" showIcon title="最近一次刷新未完成，以下为该日上一次成功同步的数据。" />}
      <div className="market-indices" aria-label="主要指数">
        {data.indices.length ? data.indices.map((item) => <div key={item.code}>
          <span>{indices[item.code] ?? item.code}</span><FitNumber value={format(item.close)} /><Change value={item.pct_chg} />
        </div>) : <div><span>主要指数</span><strong>—</strong><small>当日尚无数据</small></div>}
      </div>
      <div className="market-split">
        <Panel title="市场涨跌分布" extra={<SnapshotStamp date={data.date} updated={data.updated_at} />}>
          <p className="market-muted">有行情股票 {integer.format(data.breadth.stock_count)} 只</p>
          <Breadth breadth={data.breadth} />
        </Panel>
        <Panel title="全市场成交额">
          <div className="market-total-value"><FitNumber className="market-hero-number" value={unit(data.breadth.amount_yuan, '元')} /></div>
          <p className="market-muted">{data.previous_date ? `较 ${data.previous_date} ` : '较前次已同步交易日 '}<Change value={data.amount_change_pct} /></p>
        </Panel>
      </div>
      {import.meta.env.VITE_MARKET_BREADTH === "true" && snapshotDate && <MarketBreadth key={snapshotDate} date={snapshotDate} sectors={sectors.data?.items ?? []} />}
      <div className="market-split lower">
        <Panel title="领涨板块" extra={<Link to={datedPath('/markets/sectors', data.date)}>查看全部</Link>}>
          <LoadState query={sectors} hasContent={!!leaders.length}>
            <div className="market-mini-list">
              {leaders.slice(sectorStart, sectorStart + overviewRankSize).map((item) => <Link key={item.code} to={datedPath(`/markets/sectors/${item.code}`, data.date)}>
                <span>{item.name}<small>{item.category}</small></span><Change value={item.pct_chg} />
              </Link>)}
              {!leaders.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={sectors.data?.items.length ? '当日暂无上涨板块' : '当日板块数据尚未同步'} />}
            </div>
            {leaders.length > overviewRankSize && <div className="market-overview-pagination">
              <span className="market-muted">共 {integer.format(leaders.length)} 个上涨板块</span>
              <RankingPager label="领涨板块分页" page={shownSectorPage} total={leaders.length} onPage={onSectorPage} />
            </div>}
          </LoadState>
        </Panel>
        {snapshotDate && <OverviewTurnover date={snapshotDate} page={page} onPage={onPage} />}
      </div>
    </>}
  </LoadState>);
}

function TurnoverRanking({ date, renderPage, page, onPage }: MarketPageProps & { page: number; onPage: (page: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const query = useQuery({ queryKey: ['market-turnover', date, page], queryFn: () => marketDashboardApi.turnover(date, page) });
  const data = query.data;
  const displayedDate = data?.date ?? date;
  return renderPage(data?.date, <div className="market-turnover" ref={list}>
    <Panel title="个股成交额排行" extra={<Link to={datedPath('/markets', displayedDate)}>返回市场全景</Link>}>
      <LoadState query={query} hasContent={!!data?.items.length}>
        <div className="market-turnover-meta">
          <SnapshotStamp date={data?.date} updated={data?.updated_at} />
          {data?.total ? <span className="market-muted">共 {integer.format(data.total)} 只</span> : null}
        </div>
        {data?.status === 'stale' && <Alert type="warning" showIcon title="显示该交易日上次成功同步的行情" />}
        <Table size="small" rowKey="code" tableLayout="fixed" dataSource={data?.items ?? []}
          pagination={data && data.total > data.page_size ? {
            current: page, pageSize: data.page_size, total: data.total, showLessItems: true, showSizeChanger: false,
            onChange: (next) => { onPage(next); list.current?.scrollIntoView({ block: 'start' }); },
          } : false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={data?.total ? '这一页没有数据，请切换页码' : '该交易日暂无成交额排行'} /> }}
          columns={[
            { title: '排名', key: 'rank', width: 48, render: (_, __, index) => (page - 1) * (data?.page_size ?? turnoverApiPageSize) + index + 1 },
            { title: '股票', key: 'stock', render: (_, row) => <StockLink quote={row} date={displayedDate} /> },
            { title: '成交额', key: 'amount', align: 'right', width: 94, render: (_, row) => unit(row.amount, '元') },
            { title: '涨跌幅', key: 'change', align: 'right', width: 74, render: (_, row) => <Change value={row.pct_chg} /> },
            { title: '收盘（元）', key: 'close', align: 'right', responsive: ['md'], width: 92, render: (_, row) => format(row.close) },
            { title: '换手率', key: 'turnover', align: 'right', responsive: ['md'], width: 92,
              render: (_, row) => row.turnover_rate == null ? '—' : `${format(row.turnover_rate)}%` },
          ]} />
      </LoadState>
    </Panel>
  </div>);
}

function Sectors({ date, renderPage }: MarketPageProps) {
  const [selectedCategory, setCategory] = useState<string>();
  const [keyword, setKeyword] = useState('');
  const query = useQuery({ queryKey: ['market-sectors', date], queryFn: () => marketDashboardApi.sectors(date) });
  const data = query.data;
  const categories = [...new Set(data?.items.flatMap((item) => item.category ? [item.category] : []) ?? [])];
  const category = selectedCategory ?? (categories.includes('行业板块') ? '行业板块' : '');
  const items = data?.items.filter((item) => (!category || item.category === category) && (item.name + item.code).toLowerCase().includes(keyword.trim().toLowerCase())) ?? [];
  return renderPage(data?.date, <LoadState query={query} hasContent={!!items.length}>
    <Panel title="板块热力图" extra={<SnapshotStamp date={data?.date} updated={data?.updated_at} />}>
      <div className="market-filters">
        <Select aria-label="板块分类" value={category} onChange={setCategory} options={[
          { label: '全部分类', value: '' }, ...categories.map((value) => ({ label: value, value })),
        ]} />
        <Input aria-label="搜索板块" placeholder="搜索板块或代码" value={keyword} onChange={(e) => setKeyword(e.target.value)} allowClear />
      </div>
      <MarketHeatmap items={items} label="板块热力图" link={(item) => datedPath(`/markets/sectors/${item.code}`, data?.date)} />
    </Panel>
    <Panel title="板块涨跌排行">
      <Table size="small" rowKey="code" dataSource={items} scroll={{ x: 580 }} pagination={{ pageSize: 16, showSizeChanger: false }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的板块" /> }}
        columns={[
          { title: '板块', render: (_, row: SectorQuote) => <Link className="market-instrument"
            to={datedPath(`/markets/sectors/${row.code}`, data?.date)}><strong>{row.name}</strong><small>{row.code}</small></Link> },
          { title: '分类', dataIndex: 'category', render: (value) => value ?? '—' },
          { title: '涨跌幅', align: 'right', sorter: (a, b) => (a.pct_chg ?? -Infinity) - (b.pct_chg ?? -Infinity), render: (_, row) => <Change value={row.pct_chg} /> },
          { title: '上涨 / 下跌', align: 'right', render: (_, row) => `${format(row.up_count, integer)} / ${format(row.down_count, integer)}` },
          { title: '成交额', align: 'right', render: (_, row) => unit(row.amount, '元') },
        ]} />
    </Panel>
  </LoadState>);
}

function Trend({ points, label }: { points: { trade_date: string; close: number | null }[]; label: string }) {
  const available = points.filter((point): point is { trade_date: string; close: number } => point.close != null);
  if (!available.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无走势数据" />;
  const lo = Math.min(...available.map((p) => p.close));
  const hi = Math.max(...available.map((p) => p.close));
  const first = available[0];
  const last = available[available.length - 1];
  return <div className="market-trend">
    <div className="market-trend-label"><span>{label}</span><strong>{format(last.close)}</strong><Change value={first.close ? (last.close / first.close - 1) * 100 : null} /></div>
    <div className="market-spark" role="img" aria-label={`${label}，最低 ${format(lo)}，最高 ${format(hi)}`}>
      {available.map((p) => <span key={p.trade_date} title={`${p.trade_date} · ${format(p.close)}`}
        style={{ height: `${hi === lo ? 45 : 12 + 86 * (p.close - lo) / (hi - lo)}%` }} />)}
    </div>
    <div className="market-trend-range"><span>{first.trade_date}</span><span>{last.trade_date}</span></div>
  </div>;
}

function Sector({ date, code, renderPage }: MarketPageProps & { code: string }) {
  const { pathname, search, state } = useLocation();
  const fundsReturn = typeof state?.sectorReturn === 'string' && /^\/markets\/funds(?:\?|$)/.test(state.sectorReturn)
    ? state.sectorReturn : undefined;
  const query = useQuery({ queryKey: ['market-sector', code, date], queryFn: () => marketDashboardApi.sector(code, date) });
  const data = query.data;
  return renderPage(data?.date, <LoadState query={query} hasContent={!!data?.sector}>
    <Panel title={data?.sector?.name ?? code} extra={<Link to={fundsReturn ?? datedPath('/markets/sectors', data?.date ?? date)}>{fundsReturn ? '返回资金流向' : '返回板块排行'}</Link>}>
      <div className="market-trend-label"><SnapshotStamp date={data?.date} /><Change value={data?.sector?.pct_chg} /></div>
      <Trend label="板块收盘指数" points={data?.history ?? []} />
    </Panel>
    <Panel title="成分股热力图" extra={<SnapshotStamp date={data?.date} />}>
      <MarketHeatmap key={code} items={data?.members ?? []} label="成分股热力图"
        link={(item) => stockQuotePath(item.code.split('.')[0], data?.date ?? undefined)}
        state={marketOrigin(pathname, search, state)} />
    </Panel>
    <Panel title="当日成分股">
      {!data?.members.length ? <Empty description="该交易日没有已同步的历史成分股" /> :
        <><span className="market-muted">{integer.format(data.members.length)} 只 · {data.date}</span><StockTable items={data.members} date={data.date} /></>}
    </Panel>
  </LoadState>);
}

function Watchlist({ date, renderPage }: MarketPageProps) {
  const location = useLocation();
  const [horizon, setHorizon] = useState(10);
  const [draftHorizon, setDraftHorizon] = useState<number | null>(10);
  const userId = useTokenStore((state) => state.userId);
  const watch = useWatchlist(date);
  const custom = useAccountWatchlist(date, horizon, horizon !== 10);
  const login = useLoginPath();
  const { message } = App.useApp();
  const codes = [...new Set(watch.items.map(({ stock_code }) => stock_code))];
  const quoteDate = watch.date ?? date;
  const query = useQuery({
    queryKey: ['market-watchlist', userId, quoteDate, codes], enabled: codes.length > 0,
    queryFn: async () => {
      const first = await marketDashboardApi.quotes(codes.slice(0, 100), quoteDate);
      const rest = await Promise.all(Array.from({ length: Math.ceil(codes.length / 100) - 1 },
        (_, index) => marketDashboardApi.quotes(codes.slice((index + 1) * 100, (index + 2) * 100), first.date ?? quoteDate)));
      return { date: first.date, items: [...first.items, ...rest.flatMap((page) => page.items)] };
    },
  });
  const measured = horizon === 10 ? watch.positions : custom.data?.items;
  const positions = new Map(measured?.map((item) => [item.stock_code, item]));
  const samples = (measured ?? []).flatMap((position) => position.horizon_return_pct == null ? [] : [position.horizon_return_pct]);
  const positive = samples.filter((value) => value > 0).length;
  const rows = watch.items.map((item) => ({
    ...(query.data?.items.find((q) => q.code === item.stock_code || q.code.split('.')[0] === item.stock_code)
      ?? { code: item.stock_code, name: item.stock_name, close: null, pct_chg: null, amount: null }),
    position: positions.get(item.stock_code),
  }));
  return renderPage(query.data?.date ?? watch.date, <>
    {!watch.signedIn && <Alert showIcon type="info" title="当前浏览器的游客自选"
      description="你可以先收藏和查看行情。登录后可导入这份列表、跨设备同步，并查看加入后的表现。"
      action={<Link to={login}>登录同步</Link>} />}
    {watch.importCount > 0 && <Alert showIcon type="info" title={'此浏览器有 ' + watch.importCount + ' 只自选可以导入'}
      description="导入会合并已有列表，并保留已记录的加入时间。"
      action={<Button loading={watch.pending} onClick={async () => {
        try {
          const result = await watch.importBrowser();
          message.success('已导入 ' + result.added + ' 只，已存在的股票保留原记录');
        } catch (error) {
          message.error(error instanceof Error ? error.message : '导入未完成，请重试');
        }
      }}>导入本机自选</Button>} />}
    <LoadState query={watch.account} hasContent={!!watch.items.length}>
      <Panel title={watch.items.length ? '我的自选 · ' + watch.items.length + ' 只' : '我的自选'}
        extra={(query.data || watch.date) && <SnapshotStamp date={query.data?.date ?? watch.date} />}>
        {watch.items.length === 0 ? <Empty description="自选列表为空">
          <Link to={datedPath('/markets/stocks', date)} state={marketOrigin(location.pathname, location.search, location.state)}>浏览股票并添加自选</Link>
        </Empty> : <>
          {watch.signedIn && <>
            <div className="market-watch-stats">
              <form onSubmit={(event) => {
                event.preventDefault();
                if (draftHorizon != null && Number.isInteger(draftHorizon) && draftHorizon >= 1 && draftHorizon <= 250) setHorizon(draftHorizon);
              }}>
                <label htmlFor="watch-horizon">观察期</label>
                <input id="watch-horizon" type="number" min={1} max={250} step={1} value={draftHorizon ?? ''}
                  onChange={(event) => setDraftHorizon(event.target.value === '' ? null : event.target.valueAsNumber)} />
                <span>交易日</span><Button size="small" htmlType="submit" disabled={draftHorizon == null || draftHorizon === horizon}>应用</Button>
              </form>
              <div><strong>{horizon} 日上涨比例 {samples.length ? `${format(100 * positive / samples.length)}%` : '—'}</strong>
                <small>{horizon !== 10 && custom.isPending ? '正在统计' : horizon !== 10 && custom.isError ? '统计暂不可用' : samples.length ? `${positive} 只上涨 / ${samples.length} 只有效样本` : '暂无满观察期的有效样本'}</small></div>
            </div>
            <p className="market-muted">以加入后的第一个可用收盘价为基准。统计该基准日之后第 {horizon} 个有行情交易日的收益，未满观察期或缺行情的股票不计入上涨比例。收益按除权昨收衔接，不含交易成本。</p>
          </>}
          {query.data?.items.length ? <RefreshNotice query={query} /> :
            query.isPaused ? <p role="status">等待网络恢复</p> :
            query.isFetching ? <p role="status">正在加载自选报价…</p> :
            query.isError ? <Alert type="warning" title="当日报价暂不可用" action={<Button size="small" onClick={() => query.refetch()}>重试报价</Button>} /> :
            <p role="status">该交易日暂无报价</p>}
          <StockTable items={rows} date={query.data?.date ?? quoteDate} track={watch.signedIn} horizon={horizon} remove={async (code) => {
            try {
              await watch.removeAsync(code);
              message.success('已移出自选');
            } catch (error) {
              message.error(error instanceof Error ? error.message : '移出未完成，请重试');
              throw error;
            }
          }} />
        </>}
      </Panel>
    </LoadState>
  </>);
}

function ETFs({ date, renderPage }: MarketPageProps) {
  const [params, setParams] = useSearchParams();
  const index = params.get('index') ?? '';
  const [keyword, setKeyword] = useState('');
  const query = useQuery({ queryKey: ['market-etfs', date, index], queryFn: () => marketDashboardApi.etfs(date, index || undefined) });
  const data = query.data;
  const rows = data?.items.filter((item) => (item.name + item.code).toLowerCase().includes(keyword.trim().toLowerCase())) ?? [];
  const stamp = data?.date || (query.isSuccess && query.fetchStatus === 'idle')
    ? <SnapshotStamp date={data?.date} updated={data?.updated_at} /> : null;
  return renderPage(data?.date, <Panel title="ETF 产品对比" extra={stamp}>
    <div className="market-filters">
      <Select aria-label="跟踪指数" showSearch={{ optionFilterProp: 'label' }} value={index} onChange={(value) => setParams((old) => {
        const next = new URLSearchParams(old);
        if (value) next.set('index', value); else next.delete('index');
        return next;
      })} options={[{ label: '所有跟踪指数', value: '' }, ...(data?.indices ?? []).map((item) => ({ label: item.name, value: item.code }))]} />
      <Input aria-label="搜索 ETF" placeholder="搜索 ETF 名称或代码" value={keyword} onChange={(e) => setKeyword(e.target.value)} allowClear />
    </div>
    <LoadState query={query} hasContent={!!rows.length}>
      {data?.shares_status !== 'complete' && rows.length > 0 && <p className="market-muted">当日份额数据尚未全部同步</p>}
      <Table size="small" rowKey="code" dataSource={rows} scroll={{ x: 760 }} pagination={{ pageSize: 16, showSizeChanger: false }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的 ETF" /> }}
        columns={[
          { title: 'ETF', render: (_, row: ETFQuote) => <Link className="market-instrument"
            to={datedPath(`/markets/etfs/${row.code}`, data?.date)} state={{ etfIndex: index }}><strong>{row.name}</strong><small>{row.code}</small></Link> },
          { title: '跟踪指数', dataIndex: 'index_name', render: (value) => value || '—' },
          { title: '收盘（元）', align: 'right', render: (_, row) => format(row.close) },
          { title: '涨跌幅', align: 'right', render: (_, row) => <Change value={row.pct_chg} /> },
          { title: '成交额', align: 'right', render: (_, row) => unit(row.amount, '元') },
          { title: '总份额', align: 'right', render: (_, row) => unit(row.shares, '份') },
          { title: '份额变化', align: 'right', render: (_, row) => <span className={`market-change ${(row.shares_change ?? 0) > 0 ? 'up' : (row.shares_change ?? 0) < 0 ? 'down' : 'neutral'}`}>
            {(row.shares_change ?? 0) > 0 ? '+' : ''}{unit(row.shares_change, '份')}</span> },
        ]} />
    </LoadState>
  </Panel>);
}

function ETFHistory({ code, date, renderPage }: MarketPageProps & { code: string }) {
  const location = useLocation();
  const query = useQuery({ queryKey: ['market-etf-history', code, date], queryFn: () => marketDashboardApi.history(code, date, 60, true) });
  const items = query.data?.items ?? [];
  const actualDate = items.at(-1)?.trade_date;
  const backParams = new URLSearchParams();
  if (date) backParams.set('date', date);
  if (typeof location.state?.etfIndex === 'string' && location.state.etfIndex) backParams.set('index', location.state.etfIndex);
  return renderPage(actualDate, <LoadState query={query} hasContent={!!items.length}>
    <Panel title={query.data?.instrument?.name ?? code} extra={<Link to={`/markets/etfs${backParams.size ? '?' + backParams : ''}`}>返回 ETF 雷达</Link>}>
      <div className="market-trend-label"><span>{code} {query.data?.instrument?.index_name}</span><SnapshotStamp date={actualDate} /></div>
      {date && actualDate && date !== actualDate && <p className="market-muted">所选交易日无该 ETF 行情，显示此前最近记录。</p>}
      <Trend label="近 60 个有行情交易日收盘价" points={items} />
    </Panel>
    <Panel title="历史行情与份额">
      <Table size="small" rowKey="trade_date" dataSource={items.slice().reverse()} scroll={{ x: 620 }}
        pagination={{ pageSize: 12, showSizeChanger: false }}
        columns={[
          { title: '交易日', dataIndex: 'trade_date' },
          { title: '收盘（元）', align: 'right', render: (_, row) => format(row.close) },
          { title: '涨跌幅', align: 'right', render: (_, row) => <Change value={row.pct_chg} /> },
          { title: '成交额', align: 'right', render: (_, row) => unit(row.amount, '元') },
          { title: '份额', align: 'right', render: (_, row) => unit(row.shares, '份') },
          { title: '净值（元）', align: 'right', render: (_, row) => format(row.nav) },
        ]} />
    </Panel>
  </LoadState>);
}

export default function MarketCenter({ view: routeView }: { view: View }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const view = routeView === 'overview' && params.get('ranking') === 'turnover' ? 'turnover' : routeView;
  const { code } = useParams();
  const date = params.get('date') || undefined;
  const pageValue = Number(params.get('page') ?? 1);
  const page = Number.isInteger(pageValue) && pageValue >= 1 && pageValue <= 1000 ? pageValue : 1;
  const sectorPageValue = Number(params.get('sector_page') ?? 1);
  const sectorPage = Number.isSafeInteger(sectorPageValue) && sectorPageValue >= 1 ? sectorPageValue : 1;
  const redirectToStocks = view === 'overview' && (params.has('view') || params.has('q'));
  if (redirectToStocks) {
    return <Navigate replace to={`/markets/stocks?${params}`} state={typeof location.state?.stockQuoteReturn === 'string' ? { stockQuoteReturn: location.state.stockQuoteReturn } : undefined} />;
  }
  const selectDate = (value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set('date', value); else next.delete('date');
    next.delete('page');
    next.delete('sector_page');
    return next;
  });
  const selectPage = (key: 'page' | 'sector_page', page: number) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (page > 1) next.set(key, String(page)); else next.delete(key);
    return next;
  });
  const titles: Record<View, string> = {
    overview: '市场全景', turnover: '成交额榜', funds: '资金流向', sectors: '板块轮动', sector: '板块详情', watchlist: '自选监控', etfs: 'ETF 雷达', etf: 'ETF 详情',
  };
  // The snapshot is display-only. Only a user-selected date pins queries and navigation.
  const renderPage: MarketPageProps['renderPage'] = (snapshotDate, content) => <>
    <div className="market-heading">
      <div><span className="market-muted">行情中心 / 收盘行情</span><h1>{titles[view]}</h1></div>
      <div className="market-date">
        <label>交易日 <input aria-label="交易日" type="date" min="2020-01-01" value={date ?? snapshotDate ?? ''}
          onChange={(event) => selectDate(event.target.value)} /></label>
        {date && <Button size="small" onClick={() => selectDate('')}>最新收盘</Button>}
      </div>
    </div>
    {content}
  </>;
  const pageProps = { date, renderPage };
  return <section className="market-center">
    <nav aria-label="行情中心" className="market-navigation">
      {navigation.map(([path, title]) => path.startsWith('/markets?') || path === '/markets'
        ? <Link key={path} aria-current={(path === '/markets' ? view === 'overview' : view === 'turnover') ? 'page' : undefined}
          className={(path === '/markets' ? view === 'overview' : view === 'turnover') ? 'active' : undefined} to={datedPath(path, date)}>{title}</Link>
        : <NavLink key={path} to={datedPath(path, date)} state={path === '/markets/stocks' ? marketOrigin(location.pathname, location.search, location.state) : undefined}>{title}</NavLink>)}
    </nav>
    {view === 'overview' && <MarketOverview {...pageProps} page={page} onPage={(next) => selectPage('page', next)}
      sectorPage={sectorPage} onSectorPage={(next) => selectPage('sector_page', next)} />}
    {view === 'turnover' && <TurnoverRanking {...pageProps} page={page} onPage={(next) => selectPage('page', next)} />}
    {view === 'funds' && <MarketFunds {...pageProps} onDate={selectDate} />}
    {view === 'sectors' && <Sectors {...pageProps} />}
    {view === 'sector' && code && <Sector code={code} {...pageProps} />}
    {view === 'watchlist' && <Watchlist {...pageProps} />}
    {view === 'etfs' && <ETFs {...pageProps} />}
    {view === 'etf' && code && <ETFHistory code={code} {...pageProps} />}
  </section>;
}
