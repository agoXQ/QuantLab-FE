import type { Summary } from '@/api/researchHub';
export const colors = ['#44dcb0', '#81b6ff', '#b092f9', '#f4bb71', '#ef8590'];
export function Spark({ lines, big = false }: { lines: number[][]; big?: boolean }) {
  const values = lines.flat().filter(Number.isFinite);
  if (!values.length) return null;
  const min = Math.min(...values),
    span = Math.max(...values) - min || 1;
  return (
    <svg
      className={'chart' + (big ? ' big' : '')}
      viewBox="0 0 300 80"
      preserveAspectRatio="none"
      aria-label="收益走势"
    >
      {[10, 40, 70].map((y) => (
        <path key={y} d={'M0 ' + y + 'h300'} stroke="#2e414f" strokeDasharray="3 4" />
      ))}
      {lines.map((line, i) => (
        <polyline
          key={i}
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke={colors[i]}
          strokeWidth="2"
          points={line
            .map((x, k) => [(300 * k) / Math.max(1, line.length - 1), 75 - (70 * (x - min)) / span].join(','))
            .join(' ')}
        />
      ))}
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
