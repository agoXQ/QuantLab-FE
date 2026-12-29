import { inspectTrainingChart } from './inspectTrainingChart';
import type { InspectEvent } from './trainingQuote';
import { syncTrainingCharts } from './syncTrainingCharts';
import { observeTrainingPanes } from './observeTrainingPanes';
import './trainingPanes.css';
import { sizeQuotePlot } from './quotePlot';
import { singlePane, volumeTick } from './singlePane';
import type { PaneLayout } from './ChartWorkspace';
import { useImperativeHandle, type Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  AreaSeries,
  HistogramSeries,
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
  quotePlot?: boolean;
  initialView?: { from: string; to: string };
  initialSelection?: string;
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
  onInspect?: (event: InspectEvent) => void;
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

function moveVisibleRightToIndex(
  chart: IChartApi,
  index: number,
  visibleSpan: number,
  minSpan = MIN_VISIBLE_BARS,
) {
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
  bars,
  trades = noTrades,
  trainingStartBarIndex,
  hasMoreHistory = false,
  loadingHistory = false,
  quotePlot,
  initialView,
  initialSelection,
  layout,
  controls,
  costPrice,
  hideVolume,
  workspace,
  narrow,
  blind,
  onLoadEarlier,
  initialVisibleBars,
  onVisibleDateRangeChange,
  height = 420,
  compactDates = false,
  redUp = false,
  onCrosshairDateChange,
  onInspect,
  onBarClick,
  mainIndicators = noIndicators,
  secondaryIndicators = noIndicators,
  keepVolume = false,
}: Props) {
  const blindStart = blind ? trainingStartBarIndex : undefined;
  const formatTick = useCallback(
    (time: Time) => {
      if (!blind) return formatChartTime(time);
      const index = dayjs(formatChartTime(time)).diff(dayjs('2000-01-01'), 'day');
      if (blindStart == null) return 'K' + (index + 1);
      return index < blindStart ? 'T' + (index - blindStart) : 'D' + (index - blindStart + 1);
    },
    [blind, blindStart],
  );
  const panes = layout?.panes;
  const multi = panes != null;
  const [tops, setTops] = useState<number[]>([]);
  const locked = useRef<number | undefined>(undefined);
  const split = !!workspace && !!panes && panes.length >= 2;
  const contentRef = useRef<HTMLDivElement>(null);
  // Read the saved dates only on mount. Live range updates must never reset a drag.
  const initialQuote = useRef(quotePlot ? { range: initialView, selection: initialSelection } : {});
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const subChartRef = useRef<IChartApi | null>(null);
  const inspectRef = useRef(onInspect);
  const inspecting = !!onInspect;
  useEffect(() => {
    inspectRef.current = onInspect;
  }, [onInspect]);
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
  const effectiveVisibleStartIndex = hasInitializedRangeRef.current
    ? visibleStartIndex
    : initialVisibleStartIndex;
  const chartBars = useMemo(
    () => allChartBars.slice(effectiveVisibleStartIndex),
    [allChartBars, effectiveVisibleStartIndex],
  );
  const trainingStartVisibleIndex = useMemo(() => {
    if (trainingStartBarIndex == null) return -1;
    return chartBars.findIndex((bar) => bar.source.bar_index === trainingStartBarIndex);
  }, [chartBars, trainingStartBarIndex]);
  const candleData = useMemo<CandlestickData<Time>[]>(
    () =>
      chartBars.map((bar) => ({
        time: bar.time,
        open: bar.source.open,
        high: bar.source.partial ? bar.source.open : (bar.source.high ?? bar.source.open),
        low: bar.source.partial ? bar.source.open : (bar.source.low ?? bar.source.open),
        close: bar.source.partial ? bar.source.open : (bar.source.close ?? bar.source.open),
      })),
    [chartBars],
  );
  const upColor = redUp ? '#ff8c9b' : '#16c784';
  const downColor = redUp ? '#55d5aa' : '#ea3943';
  const volumeData = useMemo<HistogramData<Time>[]>(
    () =>
      chartBars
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
        text: workspace ? undefined : '训练开始',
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
  }, [chartBars, trades, trainingStartVisibleIndex, workspace]);

  const updateDivider = useCallback(() => {
    const chart = chartRef.current;
    const divider = dividerRef.current;
    if (!chart || !divider || trainingStartVisibleIndex < 0) {
      if (divider) {
        divider.style.display = 'none';
        divider.parentElement?.style.removeProperty('--training-start');
      }
      return;
    }
    const coordinate = chart.timeScale().logicalToCoordinate(trainingStartVisibleIndex as Logical);
    if (coordinate == null || coordinate < 0 || coordinate > (containerRef.current?.clientWidth ?? 0)) {
      divider.parentElement?.style.removeProperty('--training-start');
      divider.style.display = 'none';
      return;
    }
    divider.style.display = 'block';
    divider.classList.toggle('tw-start-right', coordinate > 65);
    divider.parentElement?.style.setProperty('--training-start', coordinate + 'px');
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
    if (
      beforeBarIndex != null &&
      beforeBarIndex > 0 &&
      hasMoreHistoryRef.current &&
      !loadingHistoryRef.current &&
      onLoadEarlierRef.current
    ) {
      pendingPrependCountRef.current = HISTORY_LOAD_CHUNK;
      const request = onLoadEarlierRef.current(beforeBarIndex);
      if (request) {
        const allowRetry = () => {
          loadingOlderRef.current = false;
        };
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
      height: workspace || quotePlot ? container.clientHeight : height,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8b949e',
        fontSize: 11,
        // The active indicator menu carries the TradingView link for both charts.
        attributionLogo: !(workspace && multi),
        panes: {
          enableResize: !(workspace || quotePlot),
          ...(quotePlot ? { separatorColor: '#304359' } : {}),
        },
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
        minBarSpacing: quotePlot ? 0.1 : workspace ? 0.5 : 3,
        fixLeftEdge: true,
        fixRightEdge: true,
        rightBarStaysOnScroll: false,
        tickMarkFormatter: (time: Time) => (compactDates ? formatTick(time).slice(5) : formatTick(time)),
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
    const candle = chart.addSeries(
      CandlestickSeries,
      {
        upColor: upColor,
        downColor: downColor,
        borderUpColor: upColor,
        borderDownColor: downColor,
        wickUpColor: upColor,
        wickDownColor: downColor,
        priceLineVisible: false,
      },
      0,
    );
    const volume = multi
      ? null
      : chart.addSeries(
          HistogramSeries,
          {
            priceFormat: { type: 'volume' },
            priceLineVisible: false,
            lastValueVisible: false,
          },
          1,
        );
    chart.panes()[0]?.setStretchFactor(4);
    chart.panes()[1]?.setStretchFactor(1);
    const handleRangeChange = (range: LogicalRange | null) => {
      if (!freeHistory) clampLeftBoundary(chart, range);
      loadOlderHistory(range);
    };
    const handleTimeRangeChange = (range: { from: Time; to: Time } | null) => {
      if (range)
        reportDateRangeRef.current?.({ from: formatChartTime(range.from), to: formatChartTime(range.to) });
    };
    const handleCrosshairMove = ({ time, logical }: MouseEventParams<Time>) => {
      const barIndex = logical == null ? undefined : crosshairBarsRef.current[logical]?.source.bar_index;
      if (inspectRef.current || locked.current != null) return;
      reportCrosshairRef.current?.(time == null ? undefined : formatChartTime(time), barIndex);
    };
    const handleBarClick = ({ time, seriesData, logical }: MouseEventParams<Time>) => {
      if (inspectRef.current) return;
      if (multi && logical != null && time != null) {
        const index = crosshairBarsRef.current[logical]?.source.bar_index;
        locked.current = locked.current === index ? undefined : index;
        reportCrosshairRef.current?.(
          locked.current == null ? undefined : formatChartTime(time),
          locked.current,
        );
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
  }, [compactDates, downColor, formatTick, freeHistory, height, multi, loadOlderHistory, upColor, workspace, quotePlot]);

  useEffect(() => {
    const chart = chartRef.current;
    const content = contentRef.current;
    if (!split || !chart || !content) return;
    const slot = chart.addPane(true);
    const subChart = createChart(content, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        // TradingView Lightweight Charts™ © 2026 TradingView, Inc. Linked in the indicator menu.
        attributionLogo: false,
        textColor: '#8b949e',
        fontSize: 11,
        panes: { enableResize: false },
      },
      grid: { vertLines: { color: '#21262d' }, horzLines: { color: '#21262d' } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { visible: false } },
      rightPriceScale: { borderColor: '#2a313c' },
      timeScale: {
        visible: false,
        minBarSpacing: 0.5,
        lockVisibleTimeRangeOnResize: true,
        fixLeftEdge: true,
        fixRightEdge: true,
      },
      handleScroll: { vertTouchDrag: false },
    });
    subChartRef.current = subChart;
    return () => {
      subChart.remove();
      subChartRef.current = null;
      if (chartRef.current === chart) {
        chart.removePane(slot.paneIndex());
        chart.applyOptions({ rightPriceScale: { minimumWidth: 0 } });
      }
    };
  }, [split, compactDates, downColor, formatTick, freeHistory, height, multi, upColor, workspace]);

  useEffect(() => {
    const canvas = containerRef.current;
    const chart = chartRef.current;
    if (!inspecting || !canvas || !chart) return;
    return inspectTrainingChart(canvas, chart, subChartRef.current, chartBars, (event) =>
      inspectRef.current?.(event),
    );
  }, [
    inspecting,
    split,
    chartBars,
    compactDates,
    downColor,
    formatTick,
    freeHistory,
    height,
    multi,
    upColor,
    workspace,
  ]);

  useImperativeHandle(
    controls,
    () => ({
      zoom(factor) {
        const chart = chartRef.current;
        const range = chart?.timeScale().getVisibleLogicalRange();
        if (!chart || !range || !chartBars.length) return;
        const span = factor
          ? Math.max(8, (range.to - range.from) * factor)
          : (initialVisibleBars ?? DEFAULT_VISIBLE_BARS) - 1;
        moveVisibleRightToIndex(chart, factor ? Math.round(range.to) : chartBars.length - 1, span, 1);
      },
    }),
    [chartBars, initialVisibleBars],
  );

  useEffect(() => {
    const series = candleRef.current;
    if (!series || !costPrice || costPrice <= 0) return;
    const line = series.createPriceLine({ price: costPrice, color: '#79a7ff', title: '成本', lineStyle: 2 });
    return () => {
      if (candleRef.current === series) series.removePriceLine(line);
    };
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
    // Resizes and phase transitions can run while history is still in flight.
    // Reindex only when the prior first candle actually moved in the data.
    const previousLeadingIndex = workspace
      ? crosshairBarsRef.current[0]?.source.bar_index
      : previousFirstBarIndexRef.current;
    const shift =
      previousLeadingIndex == null
        ? 0
        : chartBars.findIndex((bar) => bar.source.bar_index === previousLeadingIndex);
    // Prepending bars reindexes the time scale before all series are updated.
    // Clear the crosshair so hit testing cannot read stale histogram indexes.
    chart.clearCrosshairPosition();
    const prior = crosshairBarsRef.current.at(-1)?.source;
    const latest = chartBars.at(-1)?.source;
    if (workspace && (prior?.bar_index !== latest?.bar_index || prior?.partial !== latest?.partial)) {
      locked.current = undefined;
    }
    if (!hasInitializedRangeRef.current && initialQuote.current.selection) {
      locked.current = chartBars.find((b) => b.tradeDate === initialQuote.current.selection)?.source.bar_index;
    }
    if (locked.current != null && !chartBars.some((b) => b.source.bar_index === locked.current))
      locked.current = undefined;
    if (locked.current == null) reportCrosshairRef.current?.(undefined);
    crosshairBarsRef.current = chartBars;
    candle.setData(candleData);
    volume?.setData(volumeData);
    markersRef.current?.setMarkers(markers);
    if (!workspace || !hasInitializedRangeRef.current) {
      chart.timeScale().applyOptions({ fixLeftEdge: true, fixRightEdge: true, rightOffset: 0 });
    }
    if (chartBars.length === 0) return;

    if (workspace ? shift > 0 : prependCount > 0) {
      const previousRange = freeHistory
        ? rangeBeforeUpdate
        : (lastVisibleRangeRef.current ?? rangeBeforeUpdate);
      const actualPrependCount = previousLeadingIndex == null ? prependCount : Math.max(0, shift);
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
      const saved = initialQuote.current.range;
      const from = saved ? chartBars.findIndex((b) => b.tradeDate === saved.from) : -1;
      const to = saved ? chartBars.findIndex((b) => b.tradeDate === saved.to) : -1;
      if (from >= 0 && to > from) chart.timeScale().setVisibleLogicalRange({ from, to });
      else moveVisibleRightToIndex(chart, chartBars.length - 1, startingSpan, minSpan);
      hasInitializedRangeRef.current = true;
    } else if (latestBarIndex !== lastBarIndexRef.current) {
      moveVisibleRightToIndex(chart, chartBars.length - 1, visibleSpan, minSpan);
    } else if (workspace && rangeBeforeUpdate) {
      chart.timeScale().setVisibleLogicalRange(rangeBeforeUpdate);
    }
    lastBarIndexRef.current = latestBarIndex;
    updateDivider();
  }, [
    candleData,
    chartBars,
    compactDates,
    formatTick,
    freeHistory,
    height,
    initialVisibleBars,
    markers,
    updateDivider,
    volumeData,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    const volume = volumeRef.current;
    if (!chart || (!panes && !volume)) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    const subChart = subChartRef.current;
    const overlays: (() => void)[] = [];
    const addIndicators = (
      indicators: readonly IndicatorSeries[],
      pane: number,
      target: IChartApi = chart,
    ) => {
      for (const indicator of indicators) {
        if (!panes && indicator.kind === 'volume') continue;
        const options = {
          ...(indicator.label === '余额' ? { priceScaleId: 'balance' } : {}),
          color: indicator.color,
          lastValueVisible: false,
          priceLineVisible: false,
        };
        const data = chartBars.map((bar) => {
          const value = indicator.values.get(bar.source.bar_index);
          return value == null ? { time: bar.time } : { time: bar.time, value };
        });
        if (indicator.kind === 'area') {
          const area = target.addSeries(
            AreaSeries,
            { ...options, invertFilledArea: true, lineColor: indicator.color, lineWidth: 1 },
            pane,
          );
          area.setData(data);
          overlays.push(() => target.removeSeries(area));
        } else if (indicator.kind === 'histogram' || indicator.kind === 'volume') {
          const compactVolume = (quotePlot || (workspace && (narrow || split))) && indicator.kind === 'volume';
          const series = target.addSeries(
            HistogramSeries,
            compactVolume
              ? {
                  ...options,
                  priceFormat: { type: 'custom', minMove: 1, formatter: volumeTick },
                }
              : options,
            pane,
          );
          series.setData(
            data.map((point, i) => {
              if (point.value == null) return point;
              const b = chartBars[i].source;
              if (indicator.kind === 'volume')
                return { ...point, color: (b.close ?? 0) >= b.open ? upColor : downColor };
              if (indicator.label === '量比') {
                const diff = (b.close ?? 0) - (chartBars[i - 1]?.source.close ?? 0);
                return {
                  ...point,
                  color: !diff
                    ? '#8895a6'
                    : diff > 0
                      ? point.value >= 1
                        ? '#ea3943'
                        : '#ffb021'
                      : point.value >= 1
                        ? '#16c784'
                        : '#5395fa',
                };
              }
              return point.value < 0 ? { ...point, color: negativeHistogramColor } : point;
            }),
          );
          overlays.push(() => target.removeSeries(series));
        } else {
          const series = target.addSeries(LineSeries, { ...options, lineWidth: 1 }, pane);
          series.setData(data);
          overlays.push(() => target.removeSeries(series));
        }
      }
    };
    volume?.applyOptions({
      visible:
        !hideVolume &&
        (keepVolume ||
          !secondaryIndicators.length ||
          secondaryIndicators.some(({ kind }) => kind === 'volume')),
    });
    addIndicators(mainIndicators, 0);
    if (!panes) addIndicators(secondaryIndicators, keepVolume ? 2 : 1);
    const canvas = containerRef.current;
    const content = contentRef.current;
    if (subChart && content && canvas && panes) {
      const mainCount = overlays.length;
      // Preserve empty rows when indicators are replaced, including all-whitespace data.
      while (subChart.panes().length > panes.length) subChart.removePane(subChart.panes().length - 1);
      while (subChart.panes().length < panes.length) subChart.addPane(true);
      subChart.panes().forEach((row) => row.setPreserveEmptyPane(true));
      const anchor = subChart.addSeries(LineSeries, {
        visible: false,
        priceScaleId: 'training-calendar',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      anchor.setData(chartBars.map(({ time, source }) => ({ time, value: source.open })));
      overlays.push(() => subChart.removeSeries(anchor));
      panes.forEach((p, i) => addIndicators(p.series, i, subChart));
      if (range) subChart.timeScale().setVisibleLogicalRange(range);
      const stopSync = syncTrainingCharts(chart, subChart, content);
      const stop = observeTrainingPanes(
        canvas,
        content,
        chart,
        subChart,
        panes.map((p) => p.id),
        () => updateDividerRef.current(),
      );
      return () => {
        stopSync();
        stop();
        if (chartRef.current === chart) overlays.slice(0, mainCount).forEach((remove) => remove());
        if (subChartRef.current === subChart)
          overlays
            .slice(mainCount)
            .reverse()
            .forEach((remove) => remove());
      };
    }
    panes?.forEach((p, i) => addIndicators(p.series, i + 1));
    const parent = canvas?.parentElement;
    const header = workspace && panes?.length === 1 ? canvas?.querySelector<HTMLElement>('.ql-pane') : null;
    let lastLayout = '';
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const all = chart.panes();
        if (quotePlot && canvas) lastLayout = sizeQuotePlot(chart, canvas, lastLayout);
        if (header && canvas && parent && parent.clientHeight && all.length === 2) {
          const [main, sub] = all;
          const headerHeight = header.getBoundingClientRect().height;
          const mainEl = main.getHTMLElement();
          const subEl = sub.getHTMLElement();
          if (!mainEl || !subEl || !headerHeight || !sub.getHeight()) return;
          const separator = subEl.getBoundingClientRect().top - mainEl.getBoundingClientRect().bottom;
          const extra = chart.timeScale().height() + separator;
          // Measure the original flex space independently of our own min-height.
          const offset =
            canvas.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
          const available = Math.max(160, parent.clientHeight - offset) - extra;
          const size = singlePane(available, headerHeight);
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
        }
        // Price labels can change plot width without changing the logical range.
        if (workspace) updateDividerRef.current();
        const y = containerRef.current?.getBoundingClientRect().top ?? 0;
        const next = all
          .slice(1)
          .map((p) => Math.round((p.getHTMLElement()?.getBoundingClientRect().top ?? y) - y));
        setTops((old) => (old.join() === next.join() ? old : next));
      });
    };
    const observer = new ResizeObserver(measure);
    if (quotePlot && canvas) {
      observer.observe(canvas);
      canvas.querySelectorAll('.ql-pane').forEach((title) => observer.observe(title));
    }
    if (workspace || quotePlot) chart.timeScale().subscribeSizeChange(measure);
    if (header && parent) {
      observer.observe(header);
      observer.observe(parent);
      for (const child of parent.children) observer.observe(child);
    }
    if (panes) {
      chart.panes().forEach((p, j) => {
        if (!quotePlot) p.setStretchFactor(j ? 112 : Math.max(185, height - 116));
        if (j && !quotePlot) p.priceScale('right').applyOptions({ scaleMargins: { top: 0.36, bottom: 0.07 } });
        if (j && !quotePlot && panes[j - 1].id === 'margin')
          p.priceScale('balance').applyOptions({ scaleMargins: { top: 0.36, bottom: 0.07 } });
        const el = p.getHTMLElement();
        if (el) observer.observe(el);
      });
      // The candle effect already queued the quote range (initial, restored
      // or prepended). Reading it before the next frame yields the old scale.
      if (range && !quotePlot) chart.timeScale().setVisibleLogicalRange(range);
      measure();
    }
    if (keepVolume) chart.panes()[2]?.setStretchFactor(1.4);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      if (header && canvas) canvas.style.removeProperty('--single-pane-height');
      if (chartRef.current !== chart) return;
      if (workspace || quotePlot) chart.timeScale().unsubscribeSizeChange(measure);
      overlays.reverse().forEach((remove) => remove());
      volume?.applyOptions({ visible: true });
    };
  }, [
    chartBars,
    compactDates,
    freeHistory,
    height,
    keepVolume,
    mainIndicators,
    secondaryIndicators,
    panes,
    upColor,
    downColor,
    formatTick,
    workspace,
    hideVolume,
    narrow,
    split,
    quotePlot,
  ]);

  return (
    <div
      className={workspace ? 'tw-canvas' : quotePlot ? 'quote-canvas' : undefined}
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        height: quotePlot ? undefined : panes ? Math.max(185, height - 116) + 112 * panes.length + 26 : height,
        overscrollBehavior: 'contain',
      }}
    >
      {split ? (
        <div className="tw-pane-scroll" aria-label="副图" role="region" tabIndex={0}>
          <div className="tw-pane-content" ref={contentRef}>
            {layout?.headers.map((node, i) => (
              <div className="tw-pane-heading" key={panes?.[i].id}>
                {node}
                <button
                  className="tw-pane-step"
                  aria-label={i + 1 === layout.headers.length ? '回到第一张副图' : '查看下一张副图'}
                  onClick={() => {
                    const content = contentRef.current;
                    const labels = content?.querySelectorAll<HTMLElement>('.tw-pane-heading');
                    content?.parentElement?.scrollTo({
                      top: labels?.[i + 1]?.offsetTop ?? 0,
                      behavior: 'smooth',
                    });
                  }}
                >
                  {i + 1}/{layout.headers.length} {i + 1 === layout.headers.length ? '↑' : '↓'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        layout?.headers.map((node, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              top: tops[i] ?? 0,
              visibility:
                workspace && narrow && panes?.length === 1 && tops[i] == null ? 'hidden' : undefined,
              left: 0,
              right: 0,
              zIndex: 4,
            }}
          >
            {node}
          </div>
        ))
      )}
      <div
        ref={dividerRef}
        className={workspace ? 'tw-start' : undefined}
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
