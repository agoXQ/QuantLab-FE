import { createPortal } from 'react-dom';
import { inspect, trainingQuotes, type InspectEvent, type Inspection } from './trainingQuote';
import ChartWorkspace from './ChartWorkspace';
import { useCallback, useRef, useEffect, useId, useMemo, useState, type ComponentProps } from 'react';
import { Select } from 'antd';
import {
  averageTrueRangeIndicator,
  calculateIndicator,
  mainIndicators,
  movingAverageIndicator,
  secondaryIndicators,
  williamsRIndicator,
  type IndicatorSeries,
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
type Props = {
  sessionId?: string;
  chartMenu?: HTMLDivElement | null;
  quoteHost?: HTMLSpanElement | null;
} & Omit<
  ComponentProps<typeof TrainingKLineChart>,
  'mainIndicators' | 'secondaryIndicators' | 'keepVolume' | 'onCrosshairDateChange' | 'onInspect'
>;

const priceFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const preferenceKey = 'quantlab-training-chart-indicators';
const defaults: Preferences = { main: 'ma', secondary: 'macd' };
const mainOptions = Object.entries(mainPresets).map(([value, indicator]) => ({
  value: value as MainPreset,
  label: indicator.title,
}));
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });

function readPreferences(): Preferences {
  try {
    const saved: Partial<Preferences> | null = JSON.parse(localStorage.getItem(preferenceKey) ?? 'null');
    return {
      main: saved?.main && Object.hasOwn(mainPresets, saved.main) ? saved.main : defaults.main,
      secondary:
        saved?.secondary && Object.hasOwn(secondaryPresets, saved.secondary)
          ? saved.secondary
          : defaults.secondary,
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
            {indicator.label}{' '}
            {value == null ? '—' : indicator.kind === 'volume' ? compact.format(value) : value.toFixed(2)}
          </span>
        );
      })}
    </span>
  );
}

export default function TrainingIndicatorChart({
  sessionId,
  bars,
  height = 420,
  workspace,
  costPrice,
  chartMenu,
  quoteHost,
  ...props
}: Props) {
  const controls = useRef<ChartControls>(null);
  const [cost, setCost] = useState(true);
  const chartId = useId();
  const [preferences, setPreferences] = useState(readPreferences);
  const last = bars.at(-1);
  const scope = workspace ? JSON.stringify([sessionId, last?.bar_index, last?.partial]) : (sessionId ?? '');
  const [cursor, setCursor] = useState<Inspection>({ scope });
  const onInspect = useCallback(
    (event: InspectEvent) => {
      setCursor((old) => inspect(old, scope, event));
    },
    [scope],
  );
  const hover = cursor.scope === scope ? cursor.hover : undefined;
  const selected = hover ?? (cursor.scope === scope ? cursor.pin : undefined);
  const readQuote = useMemo(() => (workspace ? trainingQuotes(bars) : undefined), [bars, workspace]);
  const quote = readQuote?.(hover);
  const change = quote?.changePct;
  useEffect(() => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(preferences));
    } catch {
      // The chart still works when browser storage is unavailable.
    }
  }, [preferences]);

  const closedBars = useMemo(
    () =>
      bars
        .flatMap((bar) => {
          const { close, high, low, volume, bar_index } = bar;
          if (bar.partial || close == null || high == null || low == null) return [];
          if (![close, high, low].every((price) => Number.isFinite(price) && price > 0)) return [];
          return [{ bar_index, close, high, low, volume }];
        })
        .sort((a, b) => a.bar_index - b.bar_index),
    [bars],
  );
  const main = useMemo(
    () => calculateIndicator(mainPresets[preferences.main], closedBars),
    [preferences.main, closedBars],
  );
  const volume = useMemo(() => calculateIndicator(secondaryIndicators.volume, closedBars), [closedBars]);
  const lastClosedIndex = closedBars.at(-1)?.bar_index;
  const isHoveredClosed = selected != null && volume[0].values.has(selected);
  const readoutIndex = isHoveredClosed ? selected : lastClosedIndex;
  const showingPreviousClose = !isHoveredClosed && bars.at(-1)?.partial;
  const insufficientHistory =
    lastClosedIndex != null && main.some(({ values }) => values.get(lastClosedIndex) == null);

  const zoom = (
    <>
      <button aria-label="缩小" onClick={() => controls.current?.zoom(1.3)}>
        −
      </button>
      <button aria-label="放大" onClick={() => controls.current?.zoom(0.75)}>
        ＋
      </button>
      <button onClick={() => controls.current?.zoom(0)}>还原</button>
    </>
  );
  const toolbar = (
    <div className="training-indicator-controls" role="group" aria-label="训练图表指标">
      {workspace && (
        <>
          <button disabled={!costPrice} aria-pressed={cost && !!costPrice} onClick={() => setCost(!cost)}>
            成本线
          </button>
          {zoom}
        </>
      )}
      {!workspace && <label htmlFor={`${chartId}-main`}>主图</label>}
      <Select<MainPreset>
        id={`${chartId}-main`}
        aria-label="训练主图指标"
        options={mainOptions}
        value={preferences.main}
        onChange={(main) => setPreferences((current) => ({ ...current, main }))}
      />
    </div>
  );
  const legend = (
    <>
      <div className="training-indicator-legend" aria-label="指标读数">
        {showingPreviousClose && <span>上一根已收盘</span>}
        <IndicatorReadout series={main} barIndex={readoutIndex} />
      </div>
      {!workspace && insufficientHistory && (
        <p className="training-indicator-note">历史数据不足的指标以「—」显示。</p>
      )}
    </>
  );
  return (
    <div className="training-indicator-chart">
      {quoteHost &&
        quote &&
        createPortal(
          <>
            <b>{quote.price == null ? '—' : priceFormat.format(quote.price)}</b>
            <span className={change == null || change === 0 ? '' : change > 0 ? 'gain' : 'loss'}>
              {change == null ? '—' : (change > 0 ? '+' : '') + priceFormat.format(change) + '%'}
            </span>
          </>,
          quoteHost,
        )}
      <ChartWorkspace
        shortcuts={workspace ? zoom : null}
        narrow={props.narrow}
        toolbar={toolbar}
        legend={legend}
        menuHost={chartMenu}
        workspace={workspace}
        key={sessionId}
        session={sessionId}
        bars={bars}
        training
        selected={selected}
      >
        {(layout, legacy) => (
          <TrainingKLineChart
            {...props}
            layout={layout}
            secondaryIndicators={legacy}
            keepVolume={!!legacy?.length}
            workspace={workspace}
            controls={controls}
            costPrice={cost ? costPrice : undefined}
            bars={bars}
            height={height}
            mainIndicators={main}
            onInspect={workspace ? onInspect : undefined}
            onCrosshairDateChange={
              workspace
                ? undefined
                : (_, barIndex) =>
                    onInspect(barIndex == null ? { kind: 'leave' } : { kind: 'move', barIndex })
            }
          />
        )}
      </ChartWorkspace>
    </div>
  );
}
