import { useRef, useEffect, useId, useMemo, useState, type ComponentProps } from 'react';
import { Select } from 'antd';
import {
  averageTrueRangeIndicator, calculateIndicator, mainIndicators, movingAverageIndicator,
  secondaryIndicators, williamsRIndicator, type IndicatorSeries,
} from '@/indicators/stockIndicators';
import TrainingKLineChart, { type ChartControls } from './TrainingKLineChart';
import './trainingIndicatorChart.css';

const mainPresets = {
  ma: mainIndicators.ma,
  longMA: movingAverageIndicator([20, 60, 120, 250]),
  ema: mainIndicators.ema,
  boll: mainIndicators.boll,
  none: mainIndicators.none,
};
const secondaryPresets = {
  ...secondaryIndicators,
  wr: williamsRIndicator,
  atr: averageTrueRangeIndicator,
};

type MainPreset = keyof typeof mainPresets;
type SecondaryPreset = keyof typeof secondaryPresets;
type Preferences = { main: MainPreset; secondary: SecondaryPreset };
type Props = Omit<ComponentProps<typeof TrainingKLineChart>,
  'mainIndicators' | 'secondaryIndicators' | 'keepVolume' | 'onCrosshairDateChange'>;

const preferenceKey = 'quantlab-training-chart-indicators';
const defaults: Preferences = { main: 'ma', secondary: 'macd' };
const mainOptions = Object.entries(mainPresets).map(([value, indicator]) => ({ value: value as MainPreset, label: indicator.title }));
const secondaryOptions = Object.entries(secondaryPresets).map(([value, indicator]) => ({
  value: value as SecondaryPreset, label: value === 'volume' ? '仅成交量' : indicator.title,
}));
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });

function readPreferences(): Preferences {
  try {
    const saved: Partial<Preferences> | null = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null');
    return {
      main: saved?.main && Object.hasOwn(mainPresets, saved.main) ? saved.main : defaults.main,
      secondary: saved?.secondary && Object.hasOwn(secondaryPresets, saved.secondary) ? saved.secondary : defaults.secondary,
    };
  } catch {
    return defaults;
  }
}

function IndicatorReadout({ series, barIndex }: { series: IndicatorSeries[]; barIndex?: number }) {
  if (!series.length) return null;
  return (
    <span className="training-indicator-values">
      {series.map((indicator) => {
        const value = barIndex == null ? undefined : indicator.values.get(barIndex);
        return (
          <span key={indicator.label} style={{ color: indicator.color }}>
            {indicator.label} {value == null ? '—' : indicator.kind === 'volume' ? compact.format(value) : value.toFixed(2)}
          </span>
        );
      })}
    </span>
  );
}

export default function TrainingIndicatorChart({ bars, height = 420, workspace, costPrice, ...props }: Props) {
  const controls = useRef<ChartControls>(null);
  const [cost, setCost] = useState(true);
  const [volumeVisible, setVolumeVisible] = useState(true);
  const chartId = useId();
  const [preferences, setPreferences] = useState(readPreferences);
  const [hoveredBarIndex, setHoveredBarIndex] = useState<number>();
  useEffect(() => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(preferences));
    } catch {
      // The chart still works when browser storage is unavailable.
    }
  }, [preferences]);

  const closedBars = useMemo(() => bars.flatMap((bar) => {
    const { close, high, low, volume, bar_index } = bar;
    if (bar.partial || close == null || high == null || low == null) return [];
    if (![close, high, low].every((price) => Number.isFinite(price) && price > 0)) return [];
    return [{ bar_index, close, high, low, volume }];
  }).sort((a, b) => a.bar_index - b.bar_index), [bars]);
  const main = useMemo(() => calculateIndicator(mainPresets[preferences.main], closedBars), [preferences.main, closedBars]);
  const volume = useMemo(() => calculateIndicator(secondaryIndicators.volume, closedBars), [closedBars]);
  const secondary = useMemo(() => preferences.secondary === 'volume' ? [] :
    calculateIndicator(secondaryPresets[preferences.secondary], closedBars), [preferences.secondary, closedBars]);
  const lastClosedIndex = closedBars.at(-1)?.bar_index;
  const isHoveredClosed = hoveredBarIndex != null && volume[0].values.has(hoveredBarIndex);
  const readoutIndex = isHoveredClosed ? hoveredBarIndex : lastClosedIndex;
  const showingPreviousClose = !isHoveredClosed && bars.at(-1)?.partial;
  const insufficientHistory = lastClosedIndex != null && [...main, ...secondary].some(
    ({ values }) => values.get(lastClosedIndex) == null,
  );

  return (
    <div className="training-indicator-chart">
      <div className="training-indicator-controls" role="group" aria-label="训练图表指标">
        {workspace && <>
          <button aria-pressed={volumeVisible} onClick={() => setVolumeVisible(!volumeVisible)}>成交量</button>
          <button disabled={!costPrice} aria-pressed={cost && !!costPrice} onClick={() => setCost(!cost)}>成本线</button>
          <button aria-label="缩小" onClick={() => controls.current?.zoom(1.3)}>−</button>
          <button aria-label="放大" onClick={() => controls.current?.zoom(.75)}>＋</button>
          <button onClick={() => controls.current?.zoom(0)}>还原</button>
        </>}
        {!workspace && <label htmlFor={`${chartId}-main`}>主图</label>}
        <Select<MainPreset> id={`${chartId}-main`} aria-label="训练主图指标" options={mainOptions} value={preferences.main}
          onChange={(main) => setPreferences((current) => ({ ...current, main }))} />
        {!workspace && <label htmlFor={`${chartId}-secondary`}>副图</label>}
        <Select<SecondaryPreset> id={`${chartId}-secondary`} aria-label="训练副图指标" options={secondaryOptions} value={preferences.secondary}
          onChange={(secondary) => { if (secondary === 'volume') setVolumeVisible(true); setPreferences((current) => ({ ...current, secondary })); }} />
      </div>
      <div className="training-indicator-legend" aria-label="指标读数">
        {showingPreviousClose && <span>上一根已收盘</span>}
        <IndicatorReadout series={main} barIndex={readoutIndex} />
        {volumeVisible && <IndicatorReadout series={volume} barIndex={readoutIndex} />}
        <IndicatorReadout series={secondary} barIndex={readoutIndex} />
      </div>
      {!workspace && insufficientHistory && <p className="training-indicator-note">历史数据不足的指标以「—」显示。</p>}
      <TrainingKLineChart {...props} bars={bars} height={height + 72} mainIndicators={main}
        workspace={workspace} controls={controls} costPrice={cost ? costPrice : undefined}
        secondaryIndicators={secondary} keepVolume={volumeVisible} hideVolume={!volumeVisible}
        onCrosshairDateChange={(_, barIndex) => setHoveredBarIndex(barIndex)} />
    </div>
  );
}
