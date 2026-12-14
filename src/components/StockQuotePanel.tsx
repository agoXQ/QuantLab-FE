import PatternScreen from "./PatternScreen";
import StockPrediction from './StockPrediction';
import StockIntradayDialog from './StockIntradayDialog';
import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Grid, Segmented, Skeleton } from 'antd';
import { LineChartOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { ApiError } from '@/api/client';
import { marketApi, type MarketBar } from '@/api/market';
import { marketDashboardApi, type Quote } from '@/api/marketDashboard';
import RouteButton from '@/components/RouteButton';
import TrainingKLineChart from '@/components/TrainingKLineChart';
import { calculateIndicator, mainIndicators, secondaryIndicators, type IndicatorSeries } from '@/indicators/stockIndicators';
import { useWatchlist } from '@/store/watchlist';
import type { KLineBar } from '@/types';
import { exchangeNames } from '@/utils/stocks';
import './stockQuotePanel.css';

const ranges = [20, 60, 120];
const pageSize = 240;
const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });

type MainIndicator = keyof typeof mainIndicators;
type SecondaryIndicator = keyof typeof secondaryIndicators;
const mainOptions = Object.entries(mainIndicators).map(([value, entry]) => ({ value: value as MainIndicator, label: entry.label, title: entry.title }));
const secondaryOptions = Object.entries(secondaryIndicators).map(([value, entry]) => ({ value: value as SecondaryIndicator, label: entry.label, title: entry.title }));

type QuoteBar = KLineBar & { close: number; high: number; low: number };

function shareVolume(value?: number | null) {
  return value == null ? '—' : `${compact.format(value)}股`;
}

function chartBars(bars: MarketBar[]): QuoteBar[] {
  return bars.flatMap((bar) => {
    const open = bar.open ?? bar.open_price;
    const high = bar.high ?? bar.high_price;
    const low = bar.low ?? bar.low_price;
    const close = bar.close ?? bar.close_price;
    if (open == null || high == null || low == null || close == null) return [];
    if (![open, high, low, close].every((value) => Number.isFinite(value) && value > 0)) return [];
    return [{
      bar_index: Number(bar.trade_date.replaceAll('-', '')), trade_date: bar.trade_date, open, high, low, close,
      volume: bar.volume, amount: bar.amount, tradable: true, partial: false,
    }];
  });
}

function IndicatorValues({ series, barIndex }: { series: readonly IndicatorSeries[]; barIndex: number }) {
  return (
    <div className="stock-quote-legend">
      {series.map((item) => {
        const value = item.values.get(barIndex);
        return <span key={item.label} style={{ color: item.color }}>
          {item.label} {value == null ? '—' : (item.kind === 'volume' ? compact : price).format(value)}
        </span>;
      })}
    </div>
  );
}

function QuoteMetrics({ bar }: { bar: QuoteBar }) {
  const metrics = [
    ['开盘', price.format(bar.open)],
    ['最高', price.format(bar.high)],
    ['最低', price.format(bar.low)],
    ['成交量', shareVolume(bar.volume)],
    ['成交额', bar.amount == null ? '—' : `${compact.format(bar.amount)}元`],
  ];
  return <dl className="stock-quote-metrics">
    {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function QuoteDetails({ bar, quote }: { bar: QuoteBar; quote?: Quote }) {
  const metric = (value?: number | null, suffix = '') => value == null ? '—' : `${price.format(value)}${suffix}`;
  const amount = (value?: number | null) => value == null ? '—' : `${compact.format(value)}元`;
  const amplitude = quote?.pre_close && quote.pre_close > 0 ? (bar.high - bar.low) / quote.pre_close * 100 : undefined;
  const groups = [
    { title: '交易指标', metrics: [['昨收', metric(quote?.pre_close)], ['振幅', metric(amplitude, '%')], ['换手率', metric(quote?.turnover_rate, '%')]] },
    { title: '成交方向', metrics: [['内盘（主动卖）', shareVolume(quote?.inner_volume)], ['外盘（主动买）', shareVolume(quote?.outer_volume)]] },
    { title: '估值与市值', metrics: [['总市值', amount(quote?.market_cap)], ['流通市值', amount(quote?.float_market_cap)],
      ['市盈率 TTM', metric(quote?.pe_ttm, ' 倍')], ['市净率', metric(quote?.pb, ' 倍')], ['市销率 TTM', metric(quote?.ps_ttm, ' 倍')], ['股息率', metric(quote?.dv_ratio, '%')]] },
    { title: '主力资金', metrics: [['净流入额', amount(quote?.net_amount)], ['净流入占比', metric(quote?.net_amount_rate, '%')]] },
  ];
  return <div className="stock-quote-detail-groups">
    {groups.map(({ title, metrics }) => <div key={title}>
      <h3>{title}</h3>
      <dl>{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>)}
  </div>;
}

export default function StockQuotePanel({ code, asOfDate }: { code: string; asOfDate?: string | null }) {
  const mobile = Grid.useBreakpoint().md === false;
  const watchlist = useWatchlist();
  const [range, setRange] = useState(60);
  const [mainIndicator, setMainIndicator] = useState<MainIndicator>('ma');
  const [secondaryIndicator, setSecondaryIndicator] = useState<SecondaryIndicator>('volume');
  const [chartReset, setChartReset] = useState(0);
  const [visibleDates, setVisibleDates] = useState<{ from: string; to: string }>();
  const [crosshairDate, setCrosshairDate] = useState<string>();
  const [intradayDate, setIntradayDate] = useState<string>();
  const [showDetails, setShowDetails] = useState(false);
  const reportRange = useCallback((next: { from: string; to: string }) => {
    setVisibleDates((current) => current?.from === next.from && current.to === next.to ? current : next);
  }, []);

  const requestedDate = asOfDate && dayjs(asOfDate).format('YYYY-MM-DD') === asOfDate ? asOfDate : undefined;
  const endDate = requestedDate ?? day.format(new Date());
  const selected = useQuery({
    queryKey: ['market-security', code],
    queryFn: () => marketApi.getSecurity(code),
    retry: (count, error) => count === 0 && !(error instanceof ApiError && error.status === 404),
    staleTime: 300_000,
  });
  const quote = useQuery({
    queryKey: ['market-dashboard-quote', code, requestedDate],
    queryFn: () => marketDashboardApi.quote(code, requestedDate),
    staleTime: 60_000,
    retry: false,
  });
  const liveQuote = quote.data?.items[0];
  const stock = selected.data ? {
    ...selected.data,
    stock_name: selected.data.stock_name && selected.data.stock_name !== selected.data.stock_code
      ? selected.data.stock_name : liveQuote?.name ?? selected.data.stock_name,
  } : liveQuote ? { stock_code: code, stock_name: liveQuote.name, exchange: '', industry: '' } : undefined;
  const bars = useInfiniteQuery({
    queryKey: ['market-board-chart-history', code, endDate],
    initialPageParam: { end: endDate, source: undefined as 'daoshare' | 'existing' | undefined },
    queryFn: async ({ pageParam }) => {
      let staged: MarketBar[] | undefined;
      if (pageParam.source !== 'existing') {
        try {
          const result = await marketDashboardApi.history(code, pageParam.end, pageSize, false, true);
          if (!result.chart_ready) throw new Error('Chart history unavailable');
          staged = result.items.flatMap((bar) => {
            if (bar.open == null || bar.high == null || bar.low == null || bar.close == null ||
              ![bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(value) && value > 0)) return [];
            return [{
              stock_code: bar.code, trade_date: bar.trade_date, adjustment: 'none',
              open: bar.open, high: bar.high, low: bar.low, close: bar.close,
              volume: bar.volume ?? 0, amount: bar.amount ?? 0,
            }];
          });
          if (staged.length >= 60 || pageParam.source === 'daoshare') {
            return { items: staged, source: 'daoshare' as const };
          }
        } catch (error) {
          if (pageParam.source === 'daoshare') throw error;
        }
      }
      try {
        const result = await marketApi.getBars({
          stock_code: code, end_date: pageParam.end, period: 'day', adjustment: 'none', limit: pageSize,
        });
        if (pageParam.source === 'existing' || result.items.length >= 60 || result.items.length > (staged?.length ?? 0)) {
          return { items: result.items, source: 'existing' as const };
        }
      } catch (error) {
        if (!staged?.length) throw error;
      }
      return { items: staged ?? [], source: 'daoshare' as const };
    },
    getNextPageParam: (page, _pages, lastPage) => {
      if (page.items.length < pageSize) return undefined;
      const oldest = page.items[0]?.trade_date;
      if (!oldest) return undefined;
      const previousDay = dayjs(oldest).subtract(1, 'day').format('YYYY-MM-DD');
      return previousDay < lastPage.end ? { end: previousDay, source: page.source } : undefined;
    },
    enabled: !!stock,
    staleTime: 60_000,
  });
  const displayed = useMemo(() => chartBars(bars.data?.pages.slice().reverse().flatMap((page) => page.items) ?? []), [bars.data]);
  const mainSeries = useMemo(() => calculateIndicator(mainIndicators[mainIndicator], displayed), [mainIndicator, displayed]);
  const secondarySeries = useMemo(() => calculateIndicator(secondaryIndicators[secondaryIndicator], displayed), [secondaryIndicator, displayed]);
  const loadEarlier = useCallback(() => bars.fetchNextPage({ cancelRefetch: false }), [bars.fetchNextPage]);

  const latest = displayed.at(-1);
  const previous = displayed.at(-2);
  const latestDate = latest?.trade_date;
  const snapshotDate = liveQuote ? quote.data?.date : undefined;
  const newerQuoteDate = latestDate && snapshotDate && snapshotDate > latestDate ? snapshotDate : undefined;
  const viewed = displayed.find((bar) => bar.trade_date === (crosshairDate ?? visibleDates?.to)) ?? latest;
  const isDaoShare = bars.data?.pages[0]?.source === 'daoshare';
  const matchesQuote = isDaoShare && latest?.trade_date === quote.data?.date;
  const detail = useQuery({ queryKey: ['market-dashboard-quote', code, latestDate],
    queryFn: () => marketDashboardApi.quote(code, latestDate), enabled: showDetails && !!latestDate && !matchesQuote,
    staleTime: 60_000, retry: false });
  const detailQuote = matchesQuote ? liveQuote : detail.data?.date === latestDate ? detail.data?.items[0] : undefined;
  const dayChange = matchesQuote ? liveQuote?.pct_chg ?? undefined
    : latest && previous ? (latest.close / previous.close - 1) * 100 : undefined;
  const lowHistory = (series: readonly IndicatorSeries[]) => series.some(({ kind, values }) =>
    kind !== 'volume' && latest && values.get(latest.bar_index) == null);
  const changeClass = dayChange == null || dayChange === 0 ? '' : dayChange > 0 ? 'is-up' : 'is-down';
  const saved = !!stock && watchlist.items.some((item) => item.stock_code === stock.stock_code);

  if (!stock && (selected.isLoading || quote.isLoading)) return <Card><Skeleton active paragraph={{ rows: 5 }} /></Card>;
  if (selected.isError && !stock) {
    return selected.error instanceof ApiError && selected.error.status === 404
      ? <Card><Empty description="未找到该股票，请返回列表重新查找。" /></Card>
      : <Alert type="error" showIcon title="股票资料加载失败" action={<Button onClick={() => selected.refetch()}>重试</Button>} />;
  }
  if (!stock) return null;

  return (
    <article className="stock-quote" aria-label="个股行情">
      <section className="stock-quote-summary">
        <header className="stock-quote-heading">
          <div>
            <div className="stock-quote-meta">
              <span>{stock.stock_code}</span>
              {stock.exchange && <span>{exchangeNames[stock.exchange] ?? stock.exchange}</span>}
              {stock.industry && <span>{stock.industry}</span>}
            </div>
            <h1>{stock.stock_name || stock.stock_code}</h1>
          </div>
          <div className="stock-quote-actions">
            <Button aria-label={saved ? '移出自选' : '加入自选'} aria-pressed={saved} loading={watchlist.pending} disabled={watchlist.loading} icon={saved ? <StarFilled className="stock-quote-star" /> : <StarOutlined />}
              onClick={() => saved ? watchlist.remove(stock.stock_code) : watchlist.add(stock)}>
              {saved ? '移出自选' : '加入自选'}
            </Button>
            <RouteButton to={`/formulas/screener?${new URLSearchParams({ stocks: stock.stock_code, ...(latest?.trade_date ? { date: latest.trade_date } : {}) })}`}>
              公式选股
            </RouteButton>
            <PatternScreen code={stock.stock_code} date={requestedDate} codes={watchlist.items.map(item => item.stock_code)} />
            <StockPrediction key={stock.stock_code} code={stock.stock_code} name={stock.stock_name || stock.stock_code} />
          </div>
        </header>

        {latest && (
          <div className="stock-quote-summary-data">
            <div>
              <div className="stock-quote-price">
                <strong>{price.format(latest.close)}</strong><span>元</span>
                {dayChange != null && <span className={`stock-quote-change ${changeClass}`}>
                  {dayChange > 0 ? '+' : ''}{dayChange.toFixed(2)}%
                </span>}
              </div>
              <p className="stock-quote-note">
                {latest.trade_date} 收盘
              </p>
            </div>
            <QuoteMetrics bar={latest} />
          </div>
        )}
        {requestedDate && latest && requestedDate !== latest.trade_date && (
          <p className="stock-quote-note stock-quote-as-of">{requestedDate} 无该股票日线，显示此前最近一条记录。</p>
        )}
        {latest && <details className="stock-quote-details" onToggle={(event) => setShowDetails(event.currentTarget.open)}>
          <summary>行情详情</summary>
          {showDetails && (!matchesQuote && detail.isFetching ? <Skeleton active paragraph={{ rows: 2 }} /> : <QuoteDetails bar={latest} quote={detailQuote} />)}
        </details>}
      </section>

      {intradayDate && <StockIntradayDialog key={intradayDate} code={stock.stock_code} date={intradayDate}
        name={stock.stock_name || stock.stock_code} onClose={() => setIntradayDate(undefined)} />}
      <section className="stock-quote-chart" aria-label="历史日线">
        {bars.isLoading ? <Skeleton active paragraph={{ rows: 7 }} /> : bars.isError && !bars.data ? (
          <Alert type="error" showIcon title="行情加载失败" action={<Button onClick={() => bars.refetch()}>重试</Button>} />
        ) : !latest || !viewed ? (
          <Empty description={requestedDate ? `${requestedDate} 及之前暂无这只股票的日线` : '本地行情库暂无这只股票的日线数据'} />
        ) : (
          <>
            <div className="stock-quote-toolbar">
              <h2><LineChartOutlined aria-hidden /> 历史日线 <small>不复权</small></h2>
              <div className="stock-quote-actions">
                <Segmented aria-label="行情交易日范围" value={range} options={ranges.map((value) => ({ value, label: `${value} 日` }))}
                  onChange={(value) => { setRange(value); setVisibleDates(undefined); setCrosshairDate(undefined); }} />
                <Button size="small" onClick={() => {
                  setVisibleDates(undefined); setCrosshairDate(undefined); setChartReset((value) => value + 1);
                }}>回到最新</Button>
              </div>
            </div>
            {newerQuoteDate && <p className="stock-quote-note stock-quote-chart-note">
              最新快照为 {newerQuoteDate}，连续日线及指标截至 {latest.trade_date}。
            </p>}
            <div className="stock-quote-readout" aria-label="图表读数">
              <span>{viewed.trade_date}</span><span>开 {price.format(viewed.open)}</span>
              <span>高 {price.format(viewed.high)}</span><span>低 {price.format(viewed.low)}</span>
              <span>收 {price.format(viewed.close)}</span>
              <Button size="small" onClick={() => setIntradayDate(viewed.trade_date)}>查看分时</Button>
            </div>
            <div className="stock-quote-indicators">
              <div role="group" aria-label="主图指标">
                <span className="stock-quote-indicator-label">主图</span>
                <Segmented aria-label="主图指标" size="small" value={mainIndicator} onChange={setMainIndicator} options={mainOptions} />
                <IndicatorValues series={mainSeries} barIndex={viewed.bar_index} />
              </div>
              <div role="group" aria-label="副图指标">
                <span className="stock-quote-indicator-label">副图</span>
                <Segmented aria-label="副图指标" size="small" value={secondaryIndicator} onChange={setSecondaryIndicator} options={secondaryOptions} />
                <IndicatorValues series={secondarySeries} barIndex={viewed.bar_index} />
              </div>
            </div>
            {(lowHistory(mainSeries) || lowHistory(secondarySeries)) && <p className="stock-quote-note stock-quote-chart-note">
              可用日线不足，部分指标需要更多历史数据。
            </p>}
            <TrainingKLineChart key={`${code}-${range}-${chartReset}`} bars={displayed}
              initialVisibleBars={range} onVisibleDateRangeChange={reportRange} onCrosshairDateChange={setCrosshairDate} onBarClick={setIntradayDate}
              mainIndicators={mainSeries} secondaryIndicators={secondarySeries}
              hasMoreHistory={bars.hasNextPage && !bars.isFetchNextPageError}
              loadingHistory={bars.isFetchingNextPage} onLoadEarlier={loadEarlier}
              height={mobile ? 300 : 445} compactDates redUp />
            <div className="stock-quote-toolbar stock-quote-footer">
              <span>{visibleDates ? `${visibleDates.from} 至 ${visibleDates.to}` : '点击日 K 查看当天分时'}</span>
              {bars.isFetchingNextPage && <span role="status">正在加载更早行情…</span>}
              {bars.isFetchNextPageError && <Button size="small" onClick={loadEarlier}>重试加载更早行情</Button>}
            </div>
          </>
        )}
      </section>
    </article>
  );
}
