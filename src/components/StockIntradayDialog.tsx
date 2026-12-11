import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Empty, Grid, Modal, Skeleton } from 'antd';
import { ColorType, CrosshairMode, HistogramSeries, LineSeries, createChart, type Time, type UTCTimestamp } from 'lightweight-charts';
import { ApiError } from '@/api/client';
import { marketDashboardApi, type StockIntraday } from '@/api/marketDashboard';

const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const volume = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Shanghai' });
const timeLabel = (time: Time) => typeof time === 'number' ? clock.format(time * 1000) : '';
const up = '#e98a94';
const down = '#54cda0';
const line = '#76bcff';
const average = '#e6bf6c';

function IntradayPlot({ data, height }: { data: StockIntraday; height: number }) {
  const container = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<number>();
  const mapped = useMemo(() => {
    let shares = 0;
    let turnover = 0;
    return data.items.map((point, i) => {
      const time = Date.parse(`${data.date}T${point.time}:00+08:00`) / 1000 as UTCTimestamp;
      shares += point.volume;
      turnover += point.amount;
      return {
        time,
        value: point.price,
        average: shares > 0 && turnover > 0 ? turnover / shares : undefined,
        volume: point.volume,
        color: point.price >= (data.items[i - 1]?.price ?? data.pre_close ?? point.price) ? up : down,
      };
    });
  }, [data]);

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const timeIndex = new Map<number, number>(mapped.map(({ time }, index) => [time, index]));
    const chart = createChart(host, {
      autoSize: true, height,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#aebbd0', fontSize: 11 },
      grid: { vertLines: { color: '#253247' }, horzLines: { color: '#253247' } },
      rightPriceScale: { borderColor: '#34415a', minimumWidth: 60 },
      localization: { timeFormatter: timeLabel },
      timeScale: { timeVisible: true, secondsVisible: false, minBarSpacing: .5, borderColor: '#34415a',
        fixLeftEdge: true, fixRightEdge: true, tickMarkFormatter: timeLabel },
      crosshair: { mode: CrosshairMode.Normal },
      handleScroll: false,
      handleScale: false,
    });
    const traded = chart.addSeries(LineSeries, {
      color: line, lineWidth: 2, priceLineVisible: false, lastValueVisible: false,
      priceFormat: { type: 'price', precision: 2, minMove: .01 },
    }, 0);
    const mean = chart.addSeries(LineSeries, {
      color: average, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
    }, 0);
    const bars = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
    }, 1);
    traded.setData(mapped.map(({ time, value }) => ({ time, value })));
    mean.setData(mapped.map(({ time, average: value }) => value == null ? { time } : { time, value }));
    bars.setData(mapped.map(({ time, volume: value, color }) => ({ time, value, color })));
    chart.panes()[0]?.setStretchFactor(3);
    chart.panes()[1]?.setStretchFactor(1);
    chart.timeScale().fitContent();
    setHovered(undefined);
    chart.subscribeCrosshairMove(({ time }) => setHovered(typeof time === 'number' ? timeIndex.get(time) : undefined));
    return () => chart.remove();
  }, [mapped, height]);

  const index = hovered ?? data.items.length - 1;
  const point = data.items[index] ?? data.items[data.items.length - 1];
  const mean = mapped[index]?.average;
  const change = data.pre_close ? (point.price / data.pre_close - 1) * 100 : undefined;
  return <div>
    <div className="stock-intraday-readout">
      <span>{point.time}</span>
      <span className="stock-intraday-price">价格 <strong>{price.format(point.price)}</strong></span>
      <span className="stock-intraday-average">均价 <strong>{mean == null ? '—' : price.format(mean)}</strong></span>
      {change != null && <span>较昨收 <strong>{change > 0 ? '+' : ''}{change.toFixed(2)}%</strong></span>}
      <span>该分钟成交量 <strong>{volume.format(point.volume)}股</strong></span>
    </div>
    <div ref={container} className="stock-intraday-plot" role="img" aria-label="当日分时价格、均价和成交量" style={{ height }} />
  </div>;
}

export default function StockIntradayDialog({ code, date, name, onClose }: { code: string; date: string; name: string; onClose: () => void }) {
  const mobile = Grid.useBreakpoint().md === false;
  const query = useQuery({
    queryKey: ['market-stock-intraday', code, date],
    queryFn: () => marketDashboardApi.intraday(code, date),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    retry: false,
  });
  const status = query.error instanceof ApiError ? query.error.status : undefined;
  const title = status === 403 ? '当前数据源未开放历史分钟行情权限'
    : status === 429 ? '分时查询较多，请稍后重试'
      : status === 404 ? '所选日期暂无分时资料' : '分时行情加载失败';
  return <Modal open onCancel={onClose} footer={null} width={800} title={`${name}（${code}）分时图`}>
    <p className="stock-quote-note stock-intraday-meta">{date} · 1 分钟 · 北京时间</p>
    {query.isPending ? <Skeleton active paragraph={{ rows: 6 }} /> : query.isError
      ? <Alert type="error" showIcon title={title}
          action={status !== 403 && status !== 404 ? <Button size="small" onClick={() => query.refetch()}>重试</Button> : undefined} />
      : query.data.items.length === 0 ? <Empty description="该交易日暂无分钟行情" />
        : <IntradayPlot data={query.data} height={mobile ? 280 : 360} />}
  </Modal>;
}
