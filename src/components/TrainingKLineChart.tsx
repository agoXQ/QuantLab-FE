import { singlePane } from './singlePane';
import type {PaneLayout} from './ChartWorkspace';
import { useImperativeHandle, type Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  AreaSeries, HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Logical,
  type LogicalRange,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import dayjs from 'dayjs';
import { negativeHistogramColor, type IndicatorSeries } from '@/indicators/stockIndicators';
import type { KLineBar, TrainingTrade } from '@/types';

export type ChartControls = { zoom: (factor: number) => void };
interface Props {
  layout?: PaneLayout;
  controls?: Ref<ChartControls>;
  costPrice?: number;
  hideVolume?: boolean;
  workspace?: boolean;
  narrow?: boolean;
  blind?: boolean;
  bars: KLineBar[];
  trades?: TrainingTrade[];
  trainingStartBarIndex?: number;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadEarlier?: (beforeBarIndex: number) => void | Promise<unknown>;
  initialVisibleBars?: number;
  onVisibleDateRangeChange?: (range: { from: string; to: string }) => void;
  onCrosshairDateChange?: (date: string | undefined, barIndex?: number) => void;
  onBarClick?: (date: string) => void;
  mainIndicators?: readonly IndicatorSeries[];
  secondaryIndicators?: readonly IndicatorSeries[];
  keepVolume?: boolean;
  height?: number;
  compactDates?: boolean;
  redUp?: boolean;
}

type ChartBar = {
  source: KLineBar;
  tradeDate: string;
  time: Time;
};

const DEFAULT_VISIBLE_BARS = 120;
const MIN_VISIBLE_BARS = 40;
const HISTORY_LOAD_CHUNK = 80;
const LEFT_LOAD_THRESHOLD = 8;
const noTrades: TrainingTrade[] = [];
const noIndicators: IndicatorSeries[] = [];

function normalizeTradeDate(value: string | undefined) {
  if (!value) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  const prefix = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (prefix) return prefix[1];
  const parsed = dayjs(raw);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : undefined;
}

function tradeDateToBusinessDay(tradeDate: string) {
  const [year, month, day] = tradeDate.split('-').map(Number);
  return { year, month, day };
}

function formatChartTime(time: Time) {
  if (typeof time === 'string') return normalizeTradeDate(time) ?? time;
  if (typeof time === 'number') return dayjs.unix(time).format('YYYY-MM-DD');
  return `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`;
}

function fallbackTradeDate(barIndex: number) {
  return dayjs('2000-01-01').add(barIndex, 'day').format('YYYY-MM-DD');
}

function normalizeBars(bars: KLineBar[]): ChartBar[] {
  return bars
    .map((bar, index) => {
      const barIndex = Number.isFinite(bar.bar_index) ? bar.bar_index : index;
      const tradeDate = normalizeTradeDate(bar.trade_date) ?? fallbackTradeDate(barIndex);
      return { source: { ...bar, bar_index: barIndex }, tradeDate, time: tradeDateToBusinessDay(tradeDate) };
    })
    .sort((left, right) => left.source.bar_index - right.source.bar_index);
}

function sideOf(side: number | string): 'BUY' | 'SELL' {
  if (side === 'SELL' || side === 2) return 'SELL';
  return 'BUY';
}

function moveVisibleRightToIndex(chart: IChartApi, index: number, visibleSpan: number, minSpan = MIN_VISIBLE_BARS) {
  const span = Math.max(minSpan, Math.round(visibleSpan));
  const rightIndex = Math.max(0, index);
  chart.timeScale().setVisibleLogicalRange({
    from: Math.max(0, rightIndex - span),
    to: rightIndex,
  });
}

function clampLeftBoundary(chart: IChartApi, range: LogicalRange | null) {
  if (!range || range.from >= 0) return;
  chart.timeScale().setVisibleLogicalRange({
    from: 0,
    to: Math.max(MIN_VISIBLE_BARS, range.to - range.from),
  });
}

export default function TrainingKLineChart({
  bars, trades = noTrades, trainingStartBarIndex, hasMoreHistory = false, loadingHistory = false,
  layout, controls, costPrice, hideVolume, workspace, narrow, blind, onLoadEarlier, initialVisibleBars, onVisibleDateRangeChange, height = 420, compactDates = false, redUp = false,
  onCrosshairDateChange, onBarClick, mainIndicators = noIndicators, secondaryIndicators = noIndicators, keepVolume = false,
}: Props) {
  const blindStart = blind ? trainingStartBarIndex : undefined;
  const formatTick = useCallback((time: Time) => {
    if (!blind) return formatChartTime(time);
    const index = dayjs(formatChartTime(time)).diff(dayjs('2000-01-01'), 'day');
    if (blindStart == null) return 'K' + (index + 1);
    return index < blindStart ? 'T' + (index - blindStart) : 'D' + (index - blindStart + 1);
  }, [blind, blindStart]);
  const revealedPane = useRef<string | undefined>(undefined);
  const panes=layout?.panes; const multi=panes!=null; const [tops,setTops]=useState<number[]>([]); const locked=useRef<number|undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const hasInitializedRangeRef = useRef(false);
  const lastBarIndexRef = useRef<number | null>(null);
  const loadingOlderRef = useRef(false);
  const pendingPrependCountRef = useRef(0);
  const lastVisibleRangeRef = useRef<LogicalRange | null>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const onLoadEarlierRef = useRef(onLoadEarlier);
  const reportDateRangeRef = useRef(onVisibleDateRangeChange);
  const reportCrosshairRef = useRef(onCrosshairDateChange);
  const crosshairBarsRef = useRef<ChartBar[]>([]);
  const reportBarClickRef = useRef(onBarClick);
  const freeHistory = initialVisibleBars != null;
  const hasMoreHistoryRef = useRef(hasMoreHistory);
  const loadingHistoryRef = useRef(loadingHistory);
  const firstVisibleBarIndexRef = useRef<number | null>(null);
  const previousFirstBarIndexRef = useRef<number | null>(null);
  const effectiveVisibleStartIndexRef = useRef(0);
  const updateDividerRef = useRef<() => void>(() => undefined);
  const [visibleStartIndex, setVisibleStartIndex] = useState(0);

  const allChartBars = useMemo(() => normalizeBars(bars), [bars]);
  const initialVisibleStartIndex = 0;
  const effectiveVisibleStartIndex = hasInitializedRangeRef.current ? visibleStartIndex : initialVisibleStartIndex;
  const chartBars = useMemo(
    () => allChartBars.slice(effectiveVisibleStartIndex),
    [allChartBars, effectiveVisibleStartIndex],
  );
  const trainingStartVisibleIndex = useMemo(() => {
    if (trainingStartBarIndex == null) return -1;
    return chartBars.findIndex((bar) => bar.source.bar_index === trainingStartBarIndex);
  }, [chartBars, trainingStartBarIndex]);
  const candleData = useMemo<CandlestickData<Time>[]>(
    () => chartBars.map((bar) => ({
      time: bar.time,
      open: bar.source.open,
      high: bar.source.partial ? bar.source.open : bar.source.high ?? bar.source.open,
      low: bar.source.partial ? bar.source.open : bar.source.low ?? bar.source.open,
      close: bar.source.partial ? bar.source.open : bar.source.close ?? bar.source.open,
    })),
    [chartBars],
  );
  const upColor = redUp ? '#ff8c9b' : '#16c784';
  const downColor = redUp ? '#55d5aa' : '#ea3943';
  const volumeData = useMemo<HistogramData<Time>[]>(
    () => chartBars
      .filter((bar) => !bar.source.partial)
      .map((bar) => ({
        time: bar.time,
        value: bar.source.volume ?? 0,
        color: (bar.source.close ?? bar.source.open) >= bar.source.open ? upColor + '59' : downColor + '59',
      })),
    [chartBars, upColor, downColor],
  );
  const markers = useMemo<SeriesMarker<Time>[]>(() => {
    const barsByIndex = new Map(chartBars.map((bar) => [bar.source.bar_index, bar]));
    const nextMarkers: SeriesMarker<Time>[] = [];
    if (trainingStartVisibleIndex >= 0) {
      nextMarkers.push({
        id: 'training-start',
        time: chartBars[trainingStartVisibleIndex].time,
        position: 'aboveBar',
        color: '#f0b90b',
        shape: 'circle',
        text: '训练开始',
      });
    }
    trades.forEach((trade) => {
      const bar = barsByIndex.get(trade.bar_index);
      if (!bar) return;
      const side = sideOf(trade.side);
      nextMarkers.push({
        id: trade.trade_id,
        time: bar.time,
        position: side === 'BUY' ? 'belowBar' : 'aboveBar',
        color: side === 'BUY' ? '#16c784' : '#ea3943',
        shape: 'circle',
        text: side === 'BUY' ? 'B' : 'S',
      });
    });
    return nextMarkers;
  }, [chartBars, trades, trainingStartVisibleIndex]);

  const updateDivider = useCallback(() => {
    const chart = chartRef.current;
    const divider = dividerRef.current;
    if (!chart || !divider || trainingStartVisibleIndex < 0) {
      if (divider) divider.style.display = 'none';
      return;
    }
    const coordinate = chart.timeScale().logicalToCoordinate(trainingStartVisibleIndex as Logical);
    if (coordinate == null || coordinate < 0 || coordinate > (containerRef.current?.clientWidth ?? 0)) {
      divider.style.display = 'none';
      return;
    }
    divider.style.display = 'block';
    divider.style.transform = `translateX(${coordinate}px)`;
  }, [trainingStartVisibleIndex]);

  useEffect(() => {
    updateDividerRef.current = updateDivider;
  }, [updateDivider]);

  useEffect(() => {
    reportDateRangeRef.current = onVisibleDateRangeChange;
  }, [onVisibleDateRangeChange]);

  useEffect(() => {
    reportCrosshairRef.current = onCrosshairDateChange;
  }, [onCrosshairDateChange]);

  useEffect(() => {
    reportBarClickRef.current = onBarClick;
  }, [onBarClick]);

  useEffect(() => {
    onLoadEarlierRef.current = onLoadEarlier;
  }, [onLoadEarlier]);

  useEffect(() => {
    hasMoreHistoryRef.current = hasMoreHistory;
    loadingHistoryRef.current = loadingHistory;
  }, [hasMoreHistory, loadingHistory]);

  useEffect(() => {
    firstVisibleBarIndexRef.current = chartBars[0]?.source.bar_index ?? null;
  }, [chartBars]);

  useEffect(() => {
    effectiveVisibleStartIndexRef.current = effectiveVisibleStartIndex;
  }, [effectiveVisibleStartIndex]);

  const loadOlderHistory = useCallback((range: LogicalRange | null) => {
    lastVisibleRangeRef.current = range;
    updateDividerRef.current();
    const currentStartIndex = effectiveVisibleStartIndexRef.current;
    if (!range || loadingOlderRef.current || range.from > LEFT_LOAD_THRESHOLD) return;
    loadingOlderRef.current = true;
    previousFirstBarIndexRef.current = firstVisibleBarIndexRef.current;
    if (currentStartIndex > 0) {
      const nextStartIndex = Math.max(0, currentStartIndex - HISTORY_LOAD_CHUNK);
      pendingPrependCountRef.current = currentStartIndex - nextStartIndex;
      setVisibleStartIndex(nextStartIndex);
      return;
    }
    const beforeBarIndex = firstVisibleBarIndexRef.current;
    if (beforeBarIndex != null && beforeBarIndex > 0 && hasMoreHistoryRef.current && !loadingHistoryRef.current && onLoadEarlierRef.current) {
      pendingPrependCountRef.current = HISTORY_LOAD_CHUNK;
      const request = onLoadEarlierRef.current(beforeBarIndex);
      if (request) {
        const allowRetry = () => { loadingOlderRef.current = false; };
        request.then(allowRetry, allowRetry);
      }
      return;
    }
    loadingOlderRef.current = false;
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const chart = createChart(container, {
      autoSize: true,
      height: workspace ? container.clientHeight : height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8b949e',
        fontSize: 11,
      },
      localization: {
        locale: 'zh-CN',
        dateFormat: 'yyyy-MM-dd',
        timeFormatter: formatTick,
      },
      grid: { vertLines: { color: '#21262d' }, horzLines: { color: '#21262d' } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#6e7681', labelBackgroundColor: '#30363d' },
        horzLine: { color: '#6e7681', labelBackgroundColor: '#30363d' },
      },
      rightPriceScale: { borderColor: '#2a313c', scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: {
        borderColor: '#2a313c',
        rightOffset: 0,
        barSpacing: 7,
        lockVisibleTimeRangeOnResize: freeHistory,
        minBarSpacing: 3,
        fixLeftEdge: true,
        fixRightEdge: true,
        rightBarStaysOnScroll: false,
        tickMarkFormatter: (time: Time) => compactDates ? formatTick(time).slice(5) : formatTick(time),
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: upColor,
      downColor: downColor,
      borderUpColor: upColor,
      borderDownColor: downColor,
      wickUpColor: upColor,
      wickDownColor: downColor,
      priceLineVisible: false,
    }, 0);
    const volume = multi?null:chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceLineVisible: false,
      lastValueVisible: false,
    }, 1);
    chart.panes()[0]?.setStretchFactor(4);
    chart.panes()[1]?.setStretchFactor(1);
    const handleRangeChange = (range: LogicalRange | null) => {
      if (!freeHistory) clampLeftBoundary(chart, range);
      loadOlderHistory(range);
    };
    const handleTimeRangeChange = (range: { from: Time; to: Time } | null) => {
      if (range) reportDateRangeRef.current?.({ from: formatChartTime(range.from), to: formatChartTime(range.to) });
    };
    const handleCrosshairMove = ({ time, logical }: MouseEventParams<Time>) => {
      const barIndex = logical == null ? undefined : crosshairBarsRef.current[logical]?.source.bar_index;
      if(locked.current!=null)return;
      reportCrosshairRef.current?.(time == null ? undefined : formatChartTime(time), barIndex);
    };
    const handleBarClick = ({ time, seriesData,logical }: MouseEventParams<Time>) => {
      if(multi&&logical!=null&&time!=null){
        const index=crosshairBarsRef.current[logical]?.source.bar_index;
        locked.current=locked.current===index?undefined:index;
        reportCrosshairRef.current?.(locked.current==null?undefined:formatChartTime(time),locked.current);
        return;
      }
      if (time != null && seriesData.has(candle)) reportBarClickRef.current?.(formatChartTime(time));
    };
    chart.subscribeClick(handleBarClick);
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);
    if (freeHistory) chart.timeScale().subscribeVisibleTimeRangeChange(handleTimeRangeChange);
    chart.subscribeCrosshairMove(handleCrosshairMove);
    chartRef.current = chart;
    candleRef.current = candle;
    volumeRef.current = volume;
    markersRef.current = createSeriesMarkers(candle, []);
    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      if (freeHistory) chart.timeScale().unsubscribeVisibleTimeRangeChange(handleTimeRangeChange);
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      chart.unsubscribeClick(handleBarClick);
      markersRef.current?.detach();
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      markersRef.current = null;
      hasInitializedRangeRef.current = false;
      lastBarIndexRef.current = null;
      loadingOlderRef.current = false;
      pendingPrependCountRef.current = 0;
      lastVisibleRangeRef.current = null;
    };
  }, [compactDates, downColor, formatTick, freeHistory, height, multi, loadOlderHistory, upColor, workspace]);

  useImperativeHandle(controls, () => ({
    zoom(factor) {
      const chart = chartRef.current;
      const range = chart?.timeScale().getVisibleLogicalRange();
      if (!chart || !range || !chartBars.length) return;
      const span = factor ? Math.max(8, (range.to - range.from) * factor) : (initialVisibleBars ?? DEFAULT_VISIBLE_BARS) - 1;
      moveVisibleRightToIndex(chart, factor ? Math.round(range.to) : chartBars.length - 1, span, 1);
    },
  }), [chartBars, initialVisibleBars]);

  useEffect(() => {
    const series = candleRef.current;
    if (!series || !costPrice || costPrice <= 0) return;
    const line = series.createPriceLine({ price: costPrice, color: '#79a7ff', title: '成本', lineStyle: 2 });
    return () => { if (candleRef.current === series) series.removePriceLine(line); };
  }, [costPrice, compactDates, formatTick, downColor, freeHistory, height, upColor, workspace]);

  useEffect(() => {
    setVisibleStartIndex(initialVisibleStartIndex);
    hasInitializedRangeRef.current = false;
    lastBarIndexRef.current = null;
    loadingOlderRef.current = false;
    pendingPrependCountRef.current = 0;
    lastVisibleRangeRef.current = null;
  }, [initialVisibleStartIndex]);

  useEffect(() => {
    const candle = candleRef.current;
    const volume = volumeRef.current;
    const chart = chartRef.current;
    if (!candle || !chart) return;
    const prependCount = pendingPrependCountRef.current;
    const rangeBeforeUpdate = chart.timeScale().getVisibleLogicalRange();
    const previousLeadingIndex = previousFirstBarIndexRef.current;
    // Prepending bars reindexes the time scale before all series are updated.
    // Clear the crosshair so hit testing cannot read stale histogram indexes.
    chart.clearCrosshairPosition();
    if(locked.current!=null&&!chartBars.some(b=>b.source.bar_index===locked.current))locked.current=undefined;
    if(locked.current==null)reportCrosshairRef.current?.(undefined);
    crosshairBarsRef.current = chartBars;
    candle.setData(candleData);
    volume?.setData(volumeData);
    markersRef.current?.setMarkers(markers);
    chart.timeScale().applyOptions({ fixLeftEdge: true, fixRightEdge: true, rightOffset: 0 });
    if (chartBars.length === 0) return;

    if (prependCount > 0) {
      const previousRange = freeHistory ? rangeBeforeUpdate : lastVisibleRangeRef.current ?? rangeBeforeUpdate;
      const actualPrependCount = previousLeadingIndex == null
        ? prependCount
        : Math.max(0, chartBars.findIndex((bar) => bar.source.bar_index === previousLeadingIndex));
      if (previousRange) {
        chart.timeScale().setVisibleLogicalRange({
          from: previousRange.from + actualPrependCount,
          to: previousRange.to + actualPrependCount,
        });
      }
      pendingPrependCountRef.current = 0;
      previousFirstBarIndexRef.current = null;
      loadingOlderRef.current = false;
      updateDivider();
      return;
    }

    const latestBarIndex = chartBars[chartBars.length - 1]?.source.bar_index ?? null;
    const range = chart.timeScale().getVisibleLogicalRange();
    const minSpan = freeHistory ? 1 : MIN_VISIBLE_BARS;
    const startingSpan = initialVisibleBars == null ? DEFAULT_VISIBLE_BARS : initialVisibleBars - 1;
    const visibleSpan = range ? Math.max(minSpan, range.to - range.from) : startingSpan;
    if (!hasInitializedRangeRef.current) {
      moveVisibleRightToIndex(chart, chartBars.length - 1, startingSpan, minSpan);
      hasInitializedRangeRef.current = true;
    } else if (latestBarIndex !== lastBarIndexRef.current) {
      moveVisibleRightToIndex(chart, chartBars.length - 1, visibleSpan, minSpan);
    }
    lastBarIndexRef.current = latestBarIndex;
    updateDivider();
  }, [candleData, chartBars, compactDates, formatTick, freeHistory, height, initialVisibleBars, markers, updateDivider, volumeData]);

  useEffect(() => {
    const chart = chartRef.current;
    const volume = volumeRef.current;
    if (!chart || (!panes && !volume)) return;
    const range=chart.timeScale().getVisibleLogicalRange();
    const overlays: (ISeriesApi<'Area'> | ISeriesApi<'Line'> | ISeriesApi<'Histogram'>)[] = [];
    const addIndicators = (indicators: readonly IndicatorSeries[], pane: number) => {
      for (const indicator of indicators) {
        if (!panes && indicator.kind === 'volume') continue;
        const options = { ...(indicator.label==='余额'?{priceScaleId:'balance'}:{}),color: indicator.color, lastValueVisible: false, priceLineVisible: false };
        const data = chartBars.map((bar) => {
          const value = indicator.values.get(bar.source.bar_index);
          return value == null ? { time: bar.time } : { time: bar.time, value };
        });
        if(indicator.kind==='area'){
          const area=chart.addSeries(AreaSeries,{...options,invertFilledArea:true,lineColor:indicator.color,lineWidth:1},pane);
          area.setData(data);overlays.push(area);
        }else if (indicator.kind === 'histogram'||indicator.kind==='volume') {
          const series = chart.addSeries(HistogramSeries, options, pane);
          series.setData(data.map((point,i)=>{
            if(point.value==null)return point;
            const b=chartBars[i].source;
            if(indicator.kind==='volume')return {...point,color:(b.close??0)>=b.open?upColor:downColor};
            if(indicator.label==='量比'){
              const diff=(b.close??0)-(chartBars[i-1]?.source.close??0);
              return {...point,color:!diff?'#8895a6':diff>0?(point.value>=1?'#ea3943':'#ffb021'):(point.value>=1?'#16c784':'#5395fa')};
            }
            return point.value<0?{...point,color:negativeHistogramColor}:point;
          }));
          overlays.push(series);
        } else {
          const series = chart.addSeries(LineSeries, { ...options, lineWidth: 1 }, pane);
          series.setData(data);
          overlays.push(series);
        }
      }
    };
    volume?.applyOptions({ visible: !hideVolume && (keepVolume || !secondaryIndicators.length || secondaryIndicators.some(({ kind }) => kind === 'volume')) });
    addIndicators(mainIndicators, 0);
    if(!panes)addIndicators(secondaryIndicators, keepVolume ? 2 : 1);
    panes?.forEach((p,i)=>addIndicators(p.series,i+1));
    const canvas = containerRef.current;
    const parent = canvas?.parentElement;
    const header = workspace && narrow && panes?.length === 1
      ? canvas?.querySelector<HTMLElement>('.ql-pane') : null;
    const summary = header && parent?.querySelector<HTMLElement>('.ql-board dl');
    let lastLayout = '';
    let viewport = '';
    let capacity = 0;
    let bottomPosition = -1;
    if (!header) revealedPane.current = undefined;
    let frame=0;
    const measure=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const all=chart.panes();
        if (header && canvas && parent && parent.clientHeight && all.length === 2) {
          const [main, sub] = all;
          const headerHeight = header.getBoundingClientRect().height;
          const mainEl = main.getHTMLElement();
          const subEl = sub.getHTMLElement();
          if (!mainEl || !subEl || !headerHeight || !sub.getHeight()) return;
          const separator = subEl.getBoundingClientRect().top - mainEl.getBoundingClientRect().bottom;
          const extra = chart.timeScale().height() + separator;
          // Measure the original flex space independently of our own min-height.
          const offset = canvas.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
          const available = Math.max(160, parent.clientHeight - offset) - extra;
          // Hold the tallest quote summary so the chart cannot oscillate
          // beneath a stationary cursor when values wrap to a second line.
          if (summary && summary.clientHeight > (parseFloat(summary.style.minHeight) || 0)) {
            summary.style.minHeight = Math.ceil(summary.getBoundingClientRect().height) + 'px';
          }
          // Preserve main pane space across quote wrapping at this viewport size.
          const bounds = [parent.clientWidth, parent.clientHeight].join();
          capacity = viewport === bounds ? Math.max(capacity, available) : available;
          viewport = bounds;
          const size = singlePane(capacity, headerHeight, Math.max(185, height - 116));
          const key = [size.main, size.sub, size.top, extra].join();
          if (key !== lastLayout) {
            lastLayout = key;
            canvas.style.setProperty('--single-pane-height', Math.ceil(size.main + size.sub + extra) + 'px');
            main.setStretchFactor(size.main);
            sub.setStretchFactor(size.sub);
            const scaleMargins = { top: size.top / size.sub, bottom: size.bottom / size.sub };
            sub.priceScale('right').applyOptions({ scaleMargins });
            if (panes?.[0].id === 'margin') sub.priceScale('balance').applyOptions({ scaleMargins });
          }
          // Reveal once, then follow late text reflow only while still at the
          // bottom. Let users scroll back to the controls or expand the board.
          if (panes && (revealedPane.current !== panes[0].id ||
              (parent.scrollTop === bottomPosition && !parent.querySelector('.ql-board [aria-expanded="true"]')))) {
            const end = parent.scrollHeight - parent.clientHeight;
            if (parent.scrollTop !== end) parent.scrollTop = end;
            bottomPosition = end;
            revealedPane.current = panes[0].id;
          }
        }
        const y=containerRef.current?.getBoundingClientRect().top??0;
        const next=all.slice(1).map(p=>Math.round((p.getHTMLElement()?.getBoundingClientRect().top??y)-y));
        setTops(old=>old.join()===next.join()?old:next);
      });
    };
    const observer=new ResizeObserver(measure);
    if (header && parent) {
      observer.observe(header);
      observer.observe(parent);
      for (const child of parent.children) observer.observe(child);
    }
    if(panes){
      chart.panes().forEach((p,j)=>{
        p.setStretchFactor(j?112:Math.max(185,height-116));
        if(j)p.priceScale('right').applyOptions({scaleMargins:{top:.36,bottom:.07}});
        if(j&&panes[j-1].id==='margin')p.priceScale('balance').applyOptions({scaleMargins:{top:.36,bottom:.07}});
        const el=p.getHTMLElement();if(el)observer.observe(el);
      });
      if(range)chart.timeScale().setVisibleLogicalRange(range);
      measure();
    }
    if (keepVolume) chart.panes()[2]?.setStretchFactor(1.4);

    return () => {
      observer.disconnect();cancelAnimationFrame(frame);
      summary?.style.removeProperty('min-height');
      if (header && canvas) canvas.style.removeProperty('--single-pane-height');
      if (chartRef.current !== chart) return;
      overlays.reverse().forEach((series) => chart.removeSeries(series));
      volume?.applyOptions({ visible: true });
    };
  }, [chartBars, compactDates, freeHistory, height, keepVolume, mainIndicators, secondaryIndicators, panes, upColor,downColor,formatTick,workspace,hideVolume,narrow]);

  return (
    <div className={workspace?"tw-canvas":undefined} ref={containerRef} style={{ position: 'relative', width: '100%', minHeight:workspace&&panes&&panes.length>2?165+panes.length*96:undefined, height: panes?Math.max(185,height-116)+112*panes.length+26:height, overscrollBehavior: 'contain' }}>
      {layout?.headers.map((node,i)=><div key={i} style={{position:'absolute',top:tops[i]??0,visibility:workspace && narrow && panes?.length === 1 && tops[i]==null?'hidden':undefined,left:0,right:0,zIndex:4}}>{node}</div>)}
      <div
        ref={dividerRef}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          zIndex: 2,
          display: 'none',
          width: 1,
          borderLeft: '1px dashed #f0b90b',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
