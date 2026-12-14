import { useRef, useMemo, useCallback, useState, useEffect } from 'react';
import type { MarketBar } from '@/api/market';
import { Button, Empty } from 'antd';
import dayjs from 'dayjs';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LogicalRange,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
function mergeMarketBars(current: MarketBar[], incoming: MarketBar[]) {
  const byDate = new Map<string, MarketBar>();
  current.forEach((bar) => {
    const date = normalizeTradeDate(bar.trade_date);
    if (date) byDate.set(date, bar);
  });
  incoming.forEach((bar) => {
    const date = normalizeTradeDate(bar.trade_date);
    if (date) byDate.set(date, bar);
  });
  return Array.from(byDate.values()).sort((a, b) => {
    const left = normalizeTradeDate(a.trade_date) ?? '';
    const right = normalizeTradeDate(b.trade_date) ?? '';
    return left.localeCompare(right);
  });
}

function barOpen(bar: MarketBar) {
  return bar.open ?? bar.open_price ?? 0;
}
function barHigh(bar: MarketBar) {
  return bar.high ?? bar.high_price ?? 0;
}
function barLow(bar: MarketBar) {
  return bar.low ?? bar.low_price ?? 0;
}
function barClose(bar: MarketBar) {
  return bar.close ?? bar.close_price ?? 0;
}
function barVolume(bar: MarketBar) {
  return Number(bar.volume ?? 0);
}

const DEFAULT_VISIBLE_BARS = 120;
const MIN_VISIBLE_BARS = 40;
const PRELOAD_BAR_THRESHOLD = 80;
const KLINE_QUERY_LIMIT = 320;
const IS_DEV = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);

type PendingNextBar = {
  anchorDate: string;
  targetDate?: string;
  visibleSpan: number;
};

type ChartBar = {
  source: MarketBar;
  tradeDate: string;
  time: Time;
};

const normalizeTradeDate = (value: string | undefined) => {
  if (!value) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  const prefix = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (prefix) return prefix[1];
  const parsed = dayjs(raw);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : undefined;
};

const tradeDateToBusinessDay = (tradeDate: string) => {
  const [year, month, day] = tradeDate.split('-').map(Number);
  return { year, month, day };
};

const formatChartTime = (time: Time) => {
  if (typeof time === 'string') return normalizeTradeDate(time) ?? time;
  if (typeof time === 'number') return dayjs.unix(time).format('YYYY-MM-DD');
  return `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`;
};

const normalizeMarketBars = (bars: MarketBar[]): ChartBar[] => {
  const byDate = new Map<string, ChartBar>();
  bars.forEach((bar) => {
    const tradeDate = normalizeTradeDate(bar.trade_date);
    if (tradeDate) byDate.set(tradeDate, { source: bar, tradeDate, time: tradeDateToBusinessDay(tradeDate) });
  });
  return Array.from(byDate.values()).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
};

const nextDateIndexAfter = (dates: string[], anchorDate: string | null) => {
  if (!anchorDate) return -1;
  return dates.findIndex((date) => date > anchorDate);
};

const nearestTradingDayIndex = (dates: string[], selectedDate: string) => {
  if (dates.length === 0) return 0;
  const exact = dates.indexOf(selectedDate);
  if (exact >= 0) return exact;
  const firstAfter = dates.findIndex((d) => d > selectedDate);
  if (firstAfter < 0) return dates.length - 1;
  return Math.max(0, firstAfter - 1);
};

const initialRightBoundaryDate = (bars: ChartBar[], selectedDate: string) => {
  if (bars.length === 0) return null;
  const dates = bars.map((bar) => bar.tradeDate);
  return dates[nearestTradingDayIndex(dates, selectedDate)] ?? bars[bars.length - 1].tradeDate;
};

const visibleRightDate = (bars: ChartBar[], range: LogicalRange | null) => {
  if (bars.length === 0) return undefined;
  if (!range) return bars[bars.length - 1].tradeDate;
  const index = Math.max(0, Math.min(bars.length - 1, Math.floor(range.to)));
  return bars[index]?.tradeDate ?? bars[bars.length - 1].tradeDate;
};

const buildSelectedDateMarker = (bars: ChartBar[], selectedDate: string): SeriesMarker<Time>[] => {
  if (bars.length === 0) return [];
  const dates = bars.map((bar) => bar.tradeDate);
  const index = nearestTradingDayIndex(dates, selectedDate);
  const markerBar = bars[index];
  if (!markerBar) return [];
  return [
    {
      id: 'selected-date',
      time: markerBar.time,
      position: 'aboveBar',
      shape: 'arrowDown',
      color: '#f0b90b',
      text: markerBar.tradeDate === selectedDate ? '选股日' : `选股日 ${selectedDate}`,
    },
  ];
};

const scrollToRightEdge = (chart: IChartApi) => {
  requestAnimationFrame(() => {
    chart.timeScale().scrollToRealTime();
    chart.timeScale().scrollToPosition(0, false);
  });
  window.setTimeout(() => {
    chart.timeScale().scrollToRealTime();
    chart.timeScale().scrollToPosition(0, true);
  }, 32);
  window.setTimeout(() => {
    chart.timeScale().scrollToRealTime();
    chart.timeScale().scrollToPosition(0, false);
  }, 120);
};

const moveVisibleRightToIndex = (
  chart: IChartApi,
  index: number,
  visibleSpan: number,
  snapToRightEdge = false,
) => {
  const span = Math.max(MIN_VISIBLE_BARS, Math.round(visibleSpan));
  const to = Math.max(0, index);
  chart.timeScale().setVisibleLogicalRange({
    from: Math.max(0, to - span),
    to,
  });
  if (snapToRightEdge) scrollToRightEdge(chart);
};

function KLineChart({
  bars,
  selectedDate,
  rightBoundaryDate,
  loading,
  onLoadEarlier,
  onUnlockNext,
  onRightBoundaryChange,
}: {
  bars: MarketBar[];
  selectedDate: string;
  rightBoundaryDate?: string;
  loading: boolean;
  onLoadEarlier: (endDate: string) => void;
  onUnlockNext: (startDate: string) => void;
  onRightBoundaryChange: (date: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markerRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const loadingRef = useRef(loading);
  const loadingEarlierRef = useRef(false);
  const pendingFirstDateRef = useRef<string | null>(null);
  const preserveLogicalRangeRef = useRef<{ rightDate: string; visibleSpan: number } | null>(null);
  const pendingNextBarRef = useRef<PendingNextBar | null>(null);
  const hasInitializedRangeRef = useRef(false);
  const lastEarlierRequestAtRef = useRef(0);
  const lastLogicalRangeRef = useRef<LogicalRange | null>(null);
  const lastRangeFromRef = useRef<number | null>(null);
  const userInteractedRef = useRef(false);
  const allBarsRef = useRef<ChartBar[]>([]);
  const barsRef = useRef<ChartBar[]>([]);
  const onLoadEarlierRef = useRef(onLoadEarlier);
  const onUnlockNextRef = useRef(onUnlockNext);
  const onRightBoundaryChangeRef = useRef(onRightBoundaryChange);

  const selectedTradeDate = useMemo(() => normalizeTradeDate(selectedDate) ?? selectedDate, [selectedDate]);
  const explicitRightBoundary = useMemo(() => normalizeTradeDate(rightBoundaryDate), [rightBoundaryDate]);
  const allBars = useMemo(() => normalizeMarketBars(bars), [bars]);
  const selectedRightDate = useMemo(
    () => initialRightBoundaryDate(allBars, selectedTradeDate),
    [allBars, selectedTradeDate],
  );
  const effectiveRightDate = explicitRightBoundary ?? selectedRightDate;
  const chartBars = useMemo(
    () => (effectiveRightDate ? allBars.filter((bar) => bar.tradeDate <= effectiveRightDate) : allBars),
    [allBars, effectiveRightDate],
  );
  const candleData = useMemo<CandlestickData<Time>[]>(
    () =>
      chartBars.map((bar) => ({
        time: bar.time,
        open: barOpen(bar.source),
        high: barHigh(bar.source),
        low: barLow(bar.source),
        close: barClose(bar.source),
      })),
    [chartBars],
  );
  const volumeData = useMemo<HistogramData<Time>[]>(
    () =>
      chartBars.map((bar) => ({
        time: bar.time,
        value: barVolume(bar.source),
        color:
          barClose(bar.source) >= barOpen(bar.source) ? 'rgba(22, 199, 132, 0.55)' : 'rgba(234, 57, 67, 0.55)',
      })),
    [chartBars],
  );

  useEffect(() => {
    onLoadEarlierRef.current = onLoadEarlier;
  }, [onLoadEarlier]);

  useEffect(() => {
    onUnlockNextRef.current = onUnlockNext;
  }, [onUnlockNext]);

  useEffect(() => {
    onRightBoundaryChangeRef.current = onRightBoundaryChange;
  }, [onRightBoundaryChange]);

  useEffect(() => {
    loadingRef.current = loading;
    if (!loading) loadingEarlierRef.current = false;
  }, [loading]);

  const requestEarlier = useCallback(() => {
    const firstBar = barsRef.current[0];
    if (loadingRef.current || loadingEarlierRef.current || !firstBar) return;
    const now = Date.now();
    if (now - lastEarlierRequestAtRef.current < 800) return;
    loadingEarlierRef.current = true;
    lastEarlierRequestAtRef.current = now;
    pendingFirstDateRef.current = firstBar.tradeDate;
    const logicalRange = chartRef.current?.timeScale().getVisibleLogicalRange() ?? lastLogicalRangeRef.current;
    preserveLogicalRangeRef.current = {
      rightDate:
        visibleRightDate(barsRef.current, logicalRange) ??
        barsRef.current[barsRef.current.length - 1]?.tradeDate ??
        firstBar.tradeDate,
      visibleSpan: logicalRange
        ? Math.max(MIN_VISIBLE_BARS, logicalRange.to - logicalRange.from)
        : DEFAULT_VISIBLE_BARS,
    };
    if (IS_DEV) {
      console.debug('[KLineChart] load earlier', {
        firstDate: firstBar.tradeDate,
        logicalRange,
        preserve: preserveLogicalRangeRef.current,
      });
    }
    onLoadEarlierRef.current(dayjs(firstBar.tradeDate).subtract(1, 'day').format('YYYY-MM-DD'));
  }, []);

  const maybeRequestEarlier = useCallback(
    (range: LogicalRange | null) => {
      if (!range) return;
      const previousFrom = lastRangeFromRef.current;
      lastRangeFromRef.current = range.from;
      lastLogicalRangeRef.current = range;
      if (!userInteractedRef.current) return;
      if (previousFrom != null && range.from >= previousFrom) return;
      const visibleSpan = Math.max(1, range.to - range.from);
      const threshold = Math.max(20, Math.min(PRELOAD_BAR_THRESHOLD, Math.ceil(visibleSpan * 0.35)));
      const barsInfo = candleSeriesRef.current?.barsInLogicalRange(range);
      const barsBefore = barsInfo?.barsBefore ?? range.from;
      const shouldLoad = barsBefore <= threshold || range.from <= threshold;
      if (IS_DEV && shouldLoad) {
        console.debug('[KLineChart] preload threshold', { range, barsBefore, threshold });
      }
      if (shouldLoad) requestEarlier();
    },
    [requestEarlier],
  );

  const handleUnlockNext = useCallback(() => {
    const chart = chartRef.current;
    const currentBars = barsRef.current;
    const allDates = allBarsRef.current.map((bar) => bar.tradeDate);
    const logicalRange = chart?.timeScale().getVisibleLogicalRange() ?? lastLogicalRangeRef.current;
    const anchorDate = currentBars[currentBars.length - 1]?.tradeDate ?? selectedTradeDate;
    const visibleSpan = logicalRange
      ? Math.max(MIN_VISIBLE_BARS, logicalRange.to - logicalRange.from)
      : DEFAULT_VISIBLE_BARS;
    const nextIndex = nextDateIndexAfter(allDates, anchorDate);

    if (nextIndex >= 0) {
      pendingNextBarRef.current = { anchorDate, targetDate: allDates[nextIndex], visibleSpan };
      if (IS_DEV) console.debug('[KLineChart] unlock next local', pendingNextBarRef.current);
      onRightBoundaryChangeRef.current(allDates[nextIndex]);
      return;
    }

    const startDate = dayjs(anchorDate).add(1, 'day').format('YYYY-MM-DD');
    pendingNextBarRef.current = { anchorDate, visibleSpan };
    if (IS_DEV) console.debug('[KLineChart] request next bars', pendingNextBarRef.current);
    onUnlockNextRef.current(startDate);
  }, [selectedTradeDate]);

  useEffect(() => {
    const container = ref.current;
    if (!container) return undefined;

    const chart = createChart(container, {
      autoSize: true,
      height: 460,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8b949e',
        fontSize: 11,
      },
      localization: {
        locale: 'zh-CN',
        dateFormat: 'yyyy-MM-dd',
        timeFormatter: formatChartTime,
      },
      grid: {
        vertLines: { color: '#21262d' },
        horzLines: { color: '#21262d' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#6e7681', labelBackgroundColor: '#30363d' },
        horzLine: { color: '#6e7681', labelBackgroundColor: '#30363d' },
      },
      rightPriceScale: {
        borderColor: '#2a313c',
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: '#2a313c',
        rightOffset: 0,
        barSpacing: 7,
        minBarSpacing: 3,
        fixLeftEdge: true,
        fixRightEdge: true,
        rightBarStaysOnScroll: false,
        tickMarkFormatter: (time: Time) => formatChartTime(time),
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
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: '#16c784',
        downColor: '#ea3943',
        borderUpColor: '#16c784',
        borderDownColor: '#ea3943',
        wickUpColor: '#16c784',
        wickDownColor: '#ea3943',
        priceLineVisible: false,
      },
      0,
    );
    const volumeSeries = chart.addSeries(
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

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    markerRef.current = createSeriesMarkers(candleSeries, []);

    const handleLogicalRangeChange = (range: LogicalRange | null) => maybeRequestEarlier(range);
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleLogicalRangeChange);
    const handlePointerBoundaryCheck = () => {
      userInteractedRef.current = true;
      requestAnimationFrame(() => maybeRequestEarlier(chart.timeScale().getVisibleLogicalRange()));
    };
    const markInteracted = () => {
      userInteractedRef.current = true;
    };
    container.addEventListener('pointerdown', markInteracted);
    container.addEventListener('mouseup', handlePointerBoundaryCheck);
    container.addEventListener('touchend', handlePointerBoundaryCheck);
    container.addEventListener('wheel', handlePointerBoundaryCheck, { passive: true });

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleLogicalRangeChange);
      container.removeEventListener('pointerdown', markInteracted);
      container.removeEventListener('mouseup', handlePointerBoundaryCheck);
      container.removeEventListener('touchend', handlePointerBoundaryCheck);
      container.removeEventListener('wheel', handlePointerBoundaryCheck);
      markerRef.current?.detach();
      markerRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      chartRef.current?.remove();
      chartRef.current = null;
    };
  }, [maybeRequestEarlier]);

  useEffect(() => {
    allBarsRef.current = allBars;
    const pendingNext = pendingNextBarRef.current;
    if (!pendingNext) return;
    const allDates = allBars.map((bar) => bar.tradeDate);
    const nextIndex = nextDateIndexAfter(allDates, pendingNext.anchorDate);
    if (nextIndex >= 0) {
      pendingNextBarRef.current = { ...pendingNext, targetDate: allDates[nextIndex] };
      onRightBoundaryChangeRef.current(allDates[nextIndex]);
    }
  }, [allBars]);

  useEffect(() => {
    barsRef.current = chartBars;
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !volumeSeries) return;

    candleSeries.setData(candleData);
    volumeSeries.setData(volumeData);
    chart.timeScale().applyOptions({ fixLeftEdge: true, fixRightEdge: true, rightOffset: 0 });
    markerRef.current?.setMarkers(buildSelectedDateMarker(chartBars, selectedTradeDate));

    if (chartBars.length === 0) return;

    const pendingFirstDate = pendingFirstDateRef.current;
    if (pendingFirstDate) {
      pendingFirstDateRef.current = null;
      loadingEarlierRef.current = false;
    }

    const dates = chartBars.map((bar) => bar.tradeDate);
    const pendingNext = pendingNextBarRef.current;
    if (pendingNext) {
      const nextIndex = pendingNext.targetDate
        ? dates.indexOf(pendingNext.targetDate)
        : nextDateIndexAfter(dates, pendingNext.anchorDate);
      if (nextIndex >= 0) {
        moveVisibleRightToIndex(chart, chartBars.length - 1, pendingNext.visibleSpan, true);
        pendingNextBarRef.current = null;
        return;
      }
    }

    const preservedRange = preserveLogicalRangeRef.current;
    if (preservedRange) {
      const rightIndex = dates.indexOf(preservedRange.rightDate);
      if (rightIndex >= 0) moveVisibleRightToIndex(chart, rightIndex, preservedRange.visibleSpan);
      preserveLogicalRangeRef.current = null;
      return;
    }

    if (!hasInitializedRangeRef.current) {
      const selectedIndex = nearestTradingDayIndex(dates, selectedTradeDate);
      moveVisibleRightToIndex(chart, selectedIndex, DEFAULT_VISIBLE_BARS);
      hasInitializedRangeRef.current = true;
    }
  }, [candleData, chartBars, maybeRequestEarlier, selectedTradeDate, volumeData]);

  return (
    <div style={{ position: 'relative', width: '100%', height: 460 }}>
      <div ref={ref} style={{ width: '100%', height: '100%', overscrollBehavior: 'contain' }} />
      <Button
        size="small"
        loading={loading}
        onClick={handleUnlockNext}
        style={{ position: 'absolute', top: 8, right: 8, zIndex: 2, background: 'rgba(13, 17, 23, 0.88)' }}
      >
        下一根K线
      </Button>
      {bars.length === 0 && (
        <Empty
          description={loading ? 'K线加载中...' : '暂无K线数据'}
          style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}
        />
      )}
    </div>
  );
}

export { KLineChart, mergeMarketBars, KLINE_QUERY_LIMIT };
