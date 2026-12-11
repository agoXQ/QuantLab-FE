import { Statistic, type StatisticProps } from 'antd';
import type { CSSProperties } from 'react';

export default function ResponsiveStatistic({
  value, precision, prefix, suffix, className, ...props
}: StatisticProps) {
  const text = typeof value === 'number' && Number.isFinite(value)
    ? new Intl.NumberFormat('zh-CN', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision ?? 12,
      useGrouping: true,
    }).format(value)
    : String(value ?? '—');
  const unitWidth = (unit: unknown) => typeof unit === 'string' ? Array.from(unit).length : unit ? 1 : 0;
  const width = text.length * .72 + unitWidth(prefix) + unitWidth(suffix) + .2;

  return <Statistic {...props} className={['responsive-statistic', className].filter(Boolean).join(' ')}
    value={value} formatter={() => (
      <span className="responsive-statistic-number" style={{ '--number-width': width } as CSSProperties}>
        {prefix != null && <span className="responsive-statistic-unit">{prefix}</span>}
        {text}
        {suffix != null && <span className="responsive-statistic-unit">{suffix}</span>}
      </span>
    )} />;
}
