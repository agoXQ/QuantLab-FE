import { useId } from 'react';
import type { Summary } from '@/api/researchHub';
export const colors = ['#44dcb0', '#81b6ff', '#b092f9', '#f4bb71', '#ef8590'];
export function Spark({
  lines,
  big = false,
  label = '收益走势',
  area = false,
}: {
  lines: number[][];
  big?: boolean;
  label?: string;
  area?: boolean;
}) {
  const gradient = useId();
  const values = lines.flat().filter(Number.isFinite);
  if (!values.length) return null;
  const min = Math.min(...values),
    span = Math.max(...values) - min || 1;
  return (
    <svg
      className={'chart' + (big ? ' big' : '')}
      viewBox="0 0 300 80"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      {area && (
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={colors[0]} stopOpacity={0.24} />
            <stop offset="1" stopColor={colors[0]} stopOpacity={0} />
          </linearGradient>
        </defs>
      )}
      {[10, 40, 70].map((y) => (
        <path key={y} d={'M0 ' + y + 'h300'} stroke="#2e414f" strokeDasharray="3 4" />
      ))}
      {lines.map((line, i) => {
        const points = line
          .map((x, k) => [(300 * k) / Math.max(1, line.length - 1), 75 - (70 * (x - min)) / span].join(','))
          .join(' ');
        return (
          <g key={i}>
            {area && <polygon fill={`url(#${gradient})`} points={`0,80 ${points} 300,80`} />}
            <polyline
              fill="none"
              vectorEffect="non-scaling-stroke"
              stroke={colors[i]}
              strokeWidth="2"
              points={points}
            />
          </g>
        );
      })}
    </svg>
  );
}
export function Metrics({ s }: { s: Summary }) {
  return (
    <div>
      {s.spark && <Spark lines={[s.spark]} />}
      <div className="summary">
        <div>
          <small>累计收益</small>
          <strong style={{ color: (s.total_return ?? 0) >= 0 ? colors[0] : colors[4] }}>
            {s.total_return == null ? '—' : (s.total_return * 100).toFixed(2) + '%'}
          </strong>
        </div>
        <div>
          <small>最大回撤</small>
          <strong style={{ color: colors[4] }}>
            {s.max_drawdown == null ? '—' : (-Math.abs(s.max_drawdown) * 100).toFixed(2) + '%'}
          </strong>
        </div>
        <div>
          <small>夏普比率</small>
          <strong>{s.sharpe_ratio == null ? '—' : s.sharpe_ratio.toFixed(2)}</strong>
        </div>
      </div>
    </div>
  );
}
