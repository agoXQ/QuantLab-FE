import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { layout } from './trendLayout';
import { type Trend, type Move, type Mode, percent, money, signed } from './trendModel';
type Reading = { i: number; move?: Move };
type Props = { label: string; trend: Trend; mode: Mode; values?: (number | null)[] };
const none: (number | null)[] = [];
function ReadingText({ trend: t, mode, values = none, reading: { i, move } }: Props & { reading: Reading }) {
  const p = t.points[i],
    v = values[i],
    base = values[0];
  const ret = i === t.last ? t.totalReturn : p.return_rate;
  const rate = v != null && base ? v / base - 1 : undefined;
  if (move) {
    const fall = move === t.fall;
    return (
      <>
        <strong>
          {fall ? '最大回撤' : '最大涨幅'} {percent(move.rate)}
        </strong>
        <div>
          {t.points[move.start].trade_date} → {p.trade_date}
        </div>
        <div>历时 {move.days} 天</div>
        <div>
          {money(t.points[move.start].total_asset)} → {money(p.total_asset)}
        </div>
        <div>
          {fall ? '减少' : '增加'} {money(Math.abs(move.delta))}
        </div>
        {fall && (
          <div>
            {t.recovered != null
              ? t.points[t.recovered].trade_date + ' · ' + t.recoveryDays + ' 天收复前高'
              : '截至期末未收复'}
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <strong>{p.trade_date}</strong>
      <div>总资产 {money(p.total_asset)}</div>
      <div>累计收益 {percent(ret)}</div>
      <div>
        {i === t.last ? '期末回撤' : '当时回撤'}{' '}
        {percent(i === t.last ? t.endDrawdown : p.drawdown != null ? -Math.abs(p.drawdown) : undefined)}
      </div>
      {values.length > 0 && mode === 'market' && (
        <>
          <div>
            沪深300 {v == null ? '—' : money(v)} · {percent(rate)}
          </div>
          <div>
            超额 {rate != null && Number.isFinite(ret) ? signed((ret - rate) * 100) + ' 个百分点' : '—'}
          </div>
        </>
      )}
      {values.length > 0 && mode === 'cash' && v != null && (
        <div>
          初始资金 {money(v)} · 盈亏 {signed((p.total_asset - v) / 10000)} 万
        </div>
      )}
      {t.recovered === i && <div>收复前高</div>}
    </>
  );
}
export default function TrendPlot(props: Props) {
  const { trend: t, values = none, label } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [reading, read] = useState<Reading>();
  const id = useId();
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const plot = useMemo(() => (width > 0 ? layout(t, values, width) : null), [width, values, t]);
  if (!plot) return <div ref={ref} className="trend-canvas" />;
  const {
    height,
    left,
    right,
    x,
    y,
    Y,
    top,
    bottom,
    marks,
    lh,
    font,
    path,
    moves,
    baseline,
    ticks,
    dates,
    amount,
  } = plot;
  const focus = reading?.move;
  const color = '#56a8af';
  function pointer(e: PointerEvent<SVGSVGElement>) {
    const target = (e.target as Element).closest<SVGElement>('[data-point]')?.dataset;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = target
      ? Number(target.point)
      : Math.max(0, Math.min(t.last, Math.round(((px - left) / (right - left)) * t.last)));
    const move = target?.interval === 'rise' ? t.rise : target?.interval === 'fall' ? t.fall : undefined;
    if (i !== reading?.i || move !== reading?.move) read({ i, move });
  }
  return (
    <div ref={ref} className="trend-canvas">
      <svg
        className="trend-plot"
        role="img"
        tabIndex={0}
        aria-label={label + '，左右键逐日查看，Esc 关闭读数'}
        aria-describedby={id + '-text'}
        viewBox={'0 0 ' + width + ' ' + height}
        width="100%"
        height={height}
        onPointerMove={pointer}
        onPointerDown={pointer}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') read(undefined);
        }}
        onFocus={() => read((r) => r ?? { i: t.last })}
        onBlur={() => read(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') read(undefined);
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const i = Math.max(
              0,
              Math.min(t.last, (reading?.i ?? t.last) + (e.key === 'ArrowLeft' ? -1 : 1)),
            );
            read({ i });
          }
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#39dfba" stopOpacity=".21" />
            <stop offset="1" stopColor="#39dfba" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={left} y1={y(v)} x2={right} y2={y(v)} stroke="#314457" strokeDasharray="4 6" />
            <text x={left - 7} y={y(v) + 4} textAnchor="end">
              {amount(v)}
            </text>
          </g>
        ))}
        {dates.map((i, k) => (
          <text
            key={i}
            x={x(i)}
            y={height - 6}
            textAnchor={k === 0 ? 'start' : i === t.last ? 'end' : 'middle'}
          >
            {t.points[i].trade_date}
          </text>
        ))}
        <path d={path + 'L' + right + ',' + bottom + 'H' + left + 'Z'} fill={'url(#' + id + ')'} />
        {t.fall && (
          <rect
            x={x(t.fall.start)}
            y={Y(t.fall.start)}
            width={x(t.recovered ?? t.last) - x(t.fall.start)}
            height={Math.max(0, bottom - Y(t.fall.start))}
            fill="#fb7588"
            opacity=".07"
          />
        )}
        {t.fall && (
          <line
            x1={x(t.fall.start)}
            x2={x(t.recovered ?? t.last)}
            y1={Y(t.fall.start)}
            y2={Y(t.fall.start)}
            stroke="#ff8997"
            strokeDasharray="2 4"
            opacity=".45"
          />
        )}
        <g fill="none" strokeLinejoin="round">
          {baseline && (
            <path
              className="benchmark"
              d={baseline}
              stroke="#fac26b"
              strokeWidth="1.7"
              strokeDasharray="5 4"
            />
          )}
          <path d={path} stroke={color} strokeWidth="1.9" />
          {moves.map((m) => (
            <path
              key={m.color}
              d={m.d}
              stroke={m.color}
              strokeWidth="2.5"
              opacity={focus && focus !== m.move ? 0.32 : 1}
            />
          ))}
          {moves
            .filter((m) => m.move === focus)
            .map((m) => (
              <path key={m.color} d={m.d} stroke={m.color} strokeWidth="3.5" />
            ))}
        </g>
        {/* A one-day subpath contains only M, so it needs its own visible mark. */}
        {values.map((v, i) => {
          const isolated = values[i - 1] == null && values[i + 1] == null;
          if (v == null || (!isolated && i !== t.last)) return null;
          return (
            <circle
              key={i}
              className={isolated ? 'isolated-price' : undefined}
              cx={x(i)}
              cy={y(v)}
              r={isolated ? 2.8 : 3.5}
              fill="#fac26b"
            />
          );
        })}
        {moves.map((m) => (
          <circle
            key={m.color}
            cx={x(m.move.start)}
            cy={Y(m.move.start)}
            r="3.3"
            fill="#111b26"
            stroke={m.color}
            strokeWidth="2"
          />
        ))}
        {marks.map((m) => {
          const cx = x(m.i),
            cy = Y(m.i),
            origin = m.above ? top - m.offset - 8 : bottom + m.offset + 8;
          const start = m.above ? origin - m.h : origin;
          return (
            <g key={m.i} data-point={m.i}>
              <line x1={cx} x2={m.anchor} y1={cy} y2={origin} stroke={m.rows[0].color} opacity=".48" />
              <circle cx={cx} cy={cy} r="3.6" fill="#141b25" stroke={m.rows[0].color} strokeWidth="2" />
              {m.rows.map((row, k) => (
                <g
                  key={k}
                  data-point={m.i}
                  data-interval={row.move ? (row.move === t.fall ? 'fall' : 'rise') : undefined}
                >
                  <rect x={m.l} width={m.r - m.l} y={start + k * lh} height={lh + 2} fill="transparent" />
                  <text
                    className="annotation"
                    x={m.cx}
                    y={start + (k + 0.5) * lh + font * 0.36 + 1}
                    textAnchor="middle"
                    style={{ fill: row.color, fontSize: font, fontWeight: 600 }}
                  >
                    {row.label}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
        {t.recovered != null && (
          <path
            data-point={t.recovered}
            className="recovery"
            transform={'translate(' + x(t.recovered) + ',' + Y(t.recovered) + ')'}
            d="M0 -6L6 0L0 6L-6 0Z"
            fill="#bfdaff"
            stroke="#142231"
          />
        )}
        {reading && (
          <g pointerEvents="none">
            <line
              x1={x(reading.i)}
              x2={x(reading.i)}
              y1={top}
              y2={bottom}
              stroke="#94a9be"
              strokeDasharray="4 3"
            />
            <circle cx={x(reading.i)} cy={Y(reading.i)} r="4" fill="#e5fff7" />
            {values[reading.i] != null && (
              <circle cx={x(reading.i)} cy={y(values[reading.i]!)} r="3.5" fill="#fac26b" />
            )}
          </g>
        )}
      </svg>
      <div className="sr-trend" id={id + '-text'}>
        {marks.map((m) => m.rows.map((r) => r.label + ' ' + t.points[m.i].trade_date).join('，')).join('。')}
      </div>
      <div aria-live="polite">
        {reading && (
          <div
            role="tooltip"
            className="trend-tip"
            style={{ top: top + 6, [reading.i > t.last / 2 ? 'left' : 'right']: 6 }}
          >
            <ReadingText {...props} reading={reading} />
          </div>
        )}
      </div>
    </div>
  );
}
