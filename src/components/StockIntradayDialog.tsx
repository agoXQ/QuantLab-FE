import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Modal } from 'antd';
import { useStockIntraday, type DaySlot, type IntradayProps } from '@/hooks/useStockIntraday';
import { lastSlot, pickMinute, type Minute } from '@/hooks/stockMinutes';
import './stockIntraday.css';

const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const volume = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const up = '#e98a94';
const down = '#54cda0';
const line = '#76bcff';
const average = '#e6bf6c';
const axis = '#93a4bd';
const grid = '#293750';

function Readout({ point, date }: { point?: Minute; date: string }) {
  const change = point?.change;
  return <div className="stock-intraday-readout">
    <span>{date} {point?.time ?? '—'}</span>
    <span style={{ color: line }}>价格 <strong>{point ? price.format(point.price) : '—'}</strong></span>
    <span style={{ color: average }}>均价 <strong>{point?.average == null ? '—' : price.format(point.average)}</strong></span>
    <span>较昨收 <strong style={{ color: change ? change > 0 ? up : down : undefined }}>
      {change == null ? '—' : (change > 0 ? '+' : '') + change.toFixed(2) + '%'}
    </strong></span>
    <span>该分钟成交量 <strong>{point ? volume.format(point.volume) + '股' : '—'}</strong></span>
  </div>;
}

function MinutePlot({ slots }: { slots: DaySlot[] }) {
  const plot = useRef<SVGSVGElement>(null);
  const [size, resize] = useState({ width: 360, height: 320 });
  const [cursor, setCursor] = useState<{ index: number; point?: Minute }>();
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) resize({ width, height });
    });
    observer.observe(plot.current!);
    return () => observer.disconnect();
  }, []);
  const days = slots.map(s => s.data);
  const points = slots.flatMap(s => s.data?.points ?? []);
  const latest = points.at(-1);
  const selected = cursor?.point ?? (!cursor ? latest : undefined);
  const date = cursor ? slots[cursor.index].date : latest?.date ?? slots.at(-1)!.date;
  const prices = points.flatMap(p => p.average == null ? [p.price] : [p.price, p.average]);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 1;
  const pad = Math.max(0.01, (max - min) * 0.06);
  const peak = Math.max(...points.map(p => p.volume), 1);
  const right = Math.max(100, size.width - (size.width > 540 ? 64 : 49));
  const width = right / slots.length;
  const base = size.height - 23;
  const middle = base * 0.73;
  const px = (day: number, p: Minute) => width * (day + p.slot / lastSlot);
  const py = (v: number) => 10 + (middle - 18) * (max + pad - v) / (max - min + 2 * pad);
  function select(clientX: number) {
    const ratio = (clientX - plot.current!.getBoundingClientRect().left) / right;
    if (ratio >= 0 && ratio <= 1) setCursor(pickMinute(days, ratio));
  }
  return <>
    <Readout date={date} point={selected} />
    <svg ref={plot} className="stock-intraday-plot" role="img" aria-label="分时价格、当日均价和成交量"
      tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight Home End Escape"
      onKeyDown={e => {
        if (!points.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(e.key)) return;
        e.preventDefault();
        if (e.key === 'Escape') return setCursor(undefined);
        const current = selected ? points.indexOf(selected) : -1;
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? points.length - 1 :
          current + (e.key === 'ArrowLeft' ? -1 : 1);
        const point = points[Math.max(0, Math.min(points.length - 1, next))];
        setCursor({ index: slots.findIndex(s => s.date === point.date), point });
      }}
      onPointerMove={e => select(e.clientX)} onPointerDown={e => select(e.clientX)}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setCursor(undefined); }}>
      <g fill={axis} fontSize={11}>
        {[0, .25, .5, .75, 1].map(t => {
          const value = min + (max - min) * t;
          if (max === min && t !== .5) return null;
          return <g key={t}>
            <path d={`M0 ${py(value)}H${right}`} stroke={grid} />
            {!!points.length && <text x={right + 4} y={py(value) + 4}>{price.format(value)}</text>}
          </g>;
        })}
        <path d={`M0 ${base}H${right}V0M0 ${middle}H${right}`} fill="none" stroke={grid} />
        {!!points.length && <text x={right + 4} y={middle + 14}>{volume.format(peak)}</text>}
        {slots.map(({ date, data }, i) => {
          const paths: Record<'price'|'average'|'up'|'down', string[]> = { price: [], average: [], up: [], down: [] };
          let priorAverage = false;
          for (const point of data?.points ?? []) {
            const x = px(i, point);
            // A zero-length round cap makes even an isolated observation visible.
            paths.price.push((point.start ? 'M' : 'L') + x + ' ' + py(point.price) + (point.start ? 'h0' : ''));
            if (point.average != null) {
              const start = point.start || !priorAverage;
              paths.average.push((start ? 'M' : 'L') + x + ' ' + py(point.average) + (start ? 'h0' : ''));
            }
            priorAverage = point.average != null;
            if (point.volume > 0) paths[point.rising ? 'up' : 'down'].push('M' + x + ' ' + base + 'v-' + (base - middle - 8) * point.volume / peak);
          }
          return <g key={date} data-session={date}>
            <path d={`M${i * width} 0V${base}`} stroke="#465974" />
            <path d={`M${(i + .528) * width} 0V${base}`} stroke={grid} strokeDasharray="3 4" />
            <g fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path data-line="price" d={paths.price.join('')} stroke={line} strokeWidth={1.6} />
              <path data-line="average" d={paths.average.join('')} stroke={average} strokeWidth={1.2} />
            </g>
            <g strokeWidth={Math.max(.65, width / lastSlot * .8)}>
              <path d={paths.up.join('')} stroke={up} />
              <path d={paths.down.join('')} stroke={down} />
            </g>
            {slots.length > 1
              ? <text x={(i + .5) * width} y={base + 17} textAnchor="middle">{date.slice(5)}</text>
              : <>
                <text x={0} y={base + 17}>09:30</text>
                <text x={width * .528} y={base + 17} textAnchor="middle">11:30 / 13:00</text>
                <text x={right} y={base + 17} textAnchor="end">15:00</text>
              </>}
          </g>;
        })}
        {cursor?.point && <g pointerEvents="none">
          <path stroke={axis} strokeDasharray="4 3" d={`M${px(cursor.index, cursor.point)} 0V${base}M0 ${py(cursor.point.price)}H${right}`} />
          <circle cx={px(cursor.index, cursor.point)} cy={py(cursor.point.price)} r={3} fill={line} />
        </g>}
      </g>
    </svg>
  </>;
}

function Sessions(props: IntradayProps) {
  const { slots, issue, busy, retry } = useStockIntraday(props);
  const last = slots.map(s => s.data?.points.at(-1)).filter(Boolean).at(-1);
  return <section className="quote-intraday" aria-label={props.mode === 'five' ? '五日分时走势' : '单日分时走势'}>
    <div className="quote-intraday-meta">原始价格 · 1 分钟 · 北京时间
      {last && <span> 截至 {last.date} {last.time}</span>}
    </div>
    {issue ? <div role="alert">{issue.status}
      {issue.retry && <Button size="small" onClick={() => retry()}>重试</Button>}
    </div> : slots.length ? <>
      <MinutePlot slots={slots} />
      <div className="quote-intraday-status">
        {slots.map(s => s.status && <span key={s.date} data-date={s.date}>
          {s.date.slice(5)} · {s.status}
          {s.retry && <button type="button" aria-label={'重试 ' + s.date} disabled={busy} onClick={() => retry(s.date)}>重试</button>}
        </span>)}
      </div>
    </> : <div role="status">正在加载分时…</div>}
  </section>;
}

export function StockIntradayView(props: IntradayProps) {
  const date = props.mode === 'single' ? props.date : undefined;
  // A new identity, stock, date or mode unmounts the old queue and cursor before painting.
  const key = JSON.stringify([props.identity, props.code, props.mode, date, props.to]);
  return <Sessions key={key} {...props} date={date} />;
}

export default function StockIntradayDialog({ code, date, name, onClose }: {
  code: string; date: string; name: string; onClose: () => void;
}) {
  return <Modal open onCancel={onClose} footer={null} width={800} title={name + '（' + code + '）分时图'}>
    <StockIntradayView code={code} mode="single" date={date} />
  </Modal>;
}
