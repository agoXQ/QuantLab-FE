import { useRef, useState } from 'react';
import { Button, Empty, Skeleton } from 'antd';
import { MinusOutlined, PlusOutlined, SettingOutlined, VerticalLeftOutlined } from '@ant-design/icons';
import { ApiError } from '@/api/client';
import type { StockAdjustment, StockPeriod } from '@/api/marketDashboard';
import { useStockQuote } from '@/hooks/useStockQuote';
import { mainIndicators } from '@/indicators/stockIndicators';
import { useTokenStore } from '@/store/auth';
import type { useWatchlist } from '@/store/watchlist';
import type { StockNavigation } from '@/utils/stocks';
import ChartWorkspace from './ChartWorkspace';
import { StockIntradayView } from './StockIntradayDialog';
import { StockMainEditor, useStockMain } from './StockMainEditor';
import StockQuoteHeader from './StockQuoteHeader';
import TrainingKLineChart, { type ChartControls } from './TrainingKLineChart';
import './stockQuotePanel.css';

type Mode = 'single' | 'five' | 'k';
const periods = { day: '日 K', week: '周 K', month: '月 K' } as const;
const adjustments = { none: '不复权', pre: '前复权', post: '后复权' } as const;
const intraday = { single: '分时', five: '五日分时' } as const;
const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];
const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = { code: string; asOfDate?: string | null; navigation?: StockNavigation; watchlist: ReturnType<typeof useWatchlist> };
export default function StockQuotePanel({ code, asOfDate, navigation, watchlist }: Props) {
  const identity = useTokenStore(s => s.userId) ?? 'guest';
  const q = useStockQuote(code, asOfDate, identity);
  const main = useStockMain(q.displayed, q.viewed?.bar_index);
  const [mode, setMode] = useState<Mode>('k');
  const [editing, edit] = useState(false);
  const controls = useRef<ChartControls>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const { latest, viewed, requestedDate, selected, stock } = q;
  const period = q.loading ? q.requested.period : q.period;
  const adjustment = q.loading ? q.requested.adjustment : q.adjustment;
  function showSeries(next: StockPeriod, priceMode: StockAdjustment) {
    setMode('k');
    if (q.requested.period !== next || q.requested.adjustment !== priceMode || q.error) {
      q.changeSeries(next, priceMode);
    }
  }
  const zoom = <div className="quote-zoom">
              <button aria-label="缩小" title="缩小" onClick={() => controls.current?.zoom(1.3)}><MinusOutlined /></button>
              <button aria-label="放大" title="放大" onClick={() => controls.current?.zoom(0.75)}><PlusOutlined /></button>
              <button aria-label="回到最新" title="回到最新" onClick={q.resetView}><VerticalLeftOutlined /><span>回到最新</span></button>
            </div>;
  const infoFailed = selected.isError && !stock && !q.quote.isLoading;
  return (
    <article className="stock-quote" aria-label="个股行情">
      <section className="stock-quote-chart" aria-label="行情图表">
        <StockQuoteHeader key={identity + ':' + code} code={code} stock={stock} navigation={navigation}
          date={requestedDate} lastDay={latest?.trade_date} watchlist={watchlist} />
        <div className="stock-quote-toolbar">
          <div className="quote-period" role="group" aria-label="行情周期">
            {keys(intraday).map(value => <button key={value} aria-pressed={mode === value}
              onClick={() => setMode(value)}>{intraday[value]}</button>)}
            {keys(periods).map(value => <button key={value} aria-label={periods[value]} aria-pressed={mode === 'k' && q.period === value}
              onClick={() => showSeries(value, adjustment)}>{periods[value]}</button>)}
          </div>
          {mode === 'k' ? <>
            <select aria-label="复权方式" value={q.adjustment}
              onChange={event => showSeries(period, event.target.value as StockAdjustment)}>
              {keys(adjustments).map(value => <option key={value} value={value}>{adjustments[value]}</option>)}
            </select>
            {viewed && zoom}
          </> : <button className="quote-resume" onClick={() => setMode('k')}>返回{periods[q.period]}</button>}
        </div>
        {infoFailed && <p role="alert" className="stock-quote-note">
          {selected.error instanceof ApiError && selected.error.status === 404 ? '未找到该股票，请返回列表重新查找。' : '股票资料加载失败'}
          <Button size="small" onClick={() => selected.refetch()}>重试</Button>
        </p>}
        {mode !== 'k' ? (
          mode === 'single' && !viewed ? (q.loading ? <Skeleton active /> :
            <p role={q.empty ? 'status' : 'alert'}>
              {q.empty ? '暂无可用交易日。' : q.error || '交易日加载失败。'}
              <Button size="small" onClick={q.retry}>重试</Button>
            </p>) :
            <StockIntradayView key={[identity,code,requestedDate,mode].join(':')} identity={identity}
              code={code} mode={mode} date={viewed?.trade_date} to={requestedDate} />
        ) : <>
          {q.loading && (viewed ? <p className="stock-quote-note" role="status">正在加载{adjustments[adjustment]}{periods[period]}…</p> : <Skeleton active />)}
          {q.error && <div className="quote-error" role="alert">
            {q.empty && !viewed ? <Empty description={requestedDate ? requestedDate + ' 及之前暂无这只股票的日线' : '本地行情库暂无这只股票的日线数据'} />
              : <span>{adjustments[q.requested.adjustment]}{periods[q.requested.period]} · {q.error}</span>}
            <Button size="small" onClick={q.retry}>重试</Button>
            {q.requested.adjustment !== 'none' && <Button size="small" onClick={() => showSeries(q.requested.period, 'none')}>改选不复权</Button>}
          </div>}
          {viewed && latest && <>
            {requestedDate && latest.trade_date !== requestedDate && (
              <p className="stock-quote-note stock-quote-as-of">{requestedDate} 无该股票日线，显示此前最近一条记录。</p>
            )}
            {q.newerQuoteDate && <p className="stock-quote-note">最新快照为 {q.newerQuoteDate}，连续行情及指标截至 {latest.trade_date}。</p>}
            <div className="stock-quote-indicators">
              <div role="group" aria-label="主图指标" className="quote-main-choice">
                {keys(mainIndicators).map(id => <button key={id} title={id === main.mainIndicator ? main.title : mainIndicators[id].title} aria-pressed={main.mainIndicator === id}
                  onClick={() => main.setMainIndicator(id)}>{mainIndicators[id].label}</button>)}
                <button ref={settings} aria-label="主图参数" title="主图参数" onClick={() => edit(true)}><SettingOutlined /><span>参数</span></button>
              </div>
              {zoom}
              <div className="stock-quote-legend">
                {main.mainSeries.map(item => {
                  const v = item.values.get(viewed.bar_index);
                  return <span key={item.label} style={{color: item.color}}>{item.label} {v == null ? '—' : price.format(v)}</span>;
                })}
                {main.lowHistory && <span className="stock-quote-note" role="status">历史不足{q.hasMore &&
                  <button disabled={q.loadingEarlier} onClick={q.loadEarlier}>加载更早行情</button>}</span>}
              </div>
            </div>
            {editing && <StockMainEditor config={main.config} onApply={main.apply} onClose={() => {
              edit(false);
              settings.current?.focus();
            }} />}
            {main.warning && <p className="stock-quote-note" role="status">{main.warning}</p>}
            <ChartWorkspace key={q.viewKey} code={q.isDaoShare ? code : undefined} version={q.version}
              quoteView={{period: q.period, adjusted: q.adjustment !== 'none', asOf: q.effectiveTo}}
              reloadHistory={q.reload} bars={q.displayed} selected={viewed.bar_index} quote={q.detailQuote}>
              {layout => <div className="stock-chart-plot">
                <TrainingKLineChart quotePlot controls={controls} layout={layout} bars={q.displayed}
                  initialVisibleBars={60} initialView={q.visibleDates} initialSelection={q.crosshairDate}
                  onVisibleDateRangeChange={q.reportRange} onCrosshairDateChange={q.setCrosshairDate}
                  mainIndicators={main.mainSeries} hasMoreHistory={q.hasMore && !q.earlierError}
                  loadingHistory={q.loadingEarlier} onLoadEarlier={q.loadEarlier} compactDates={q.period === 'day'} redUp />
              </div>}
            </ChartWorkspace>
            <div className="stock-quote-footer" role="status">
              {q.loadingEarlier && '正在加载更早行情…'}
              {q.earlierError && <>{q.earlierError} <Button size="small" onClick={q.loadEarlier}>重试加载更早行情</Button>
                <Button size="small" onClick={q.reload}>刷新全部</Button></>}
            </div>
          </>}
        </>}
      </section>
    </article>
  );
}
