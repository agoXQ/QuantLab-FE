// Colors a numeric value by sign: green for positive (returns), red
// for negative, muted for zero. The platform's semantic palette.
import { Typography } from 'antd';
import { roundedMetric } from '@/utils/metricDisplay';

const { Text } = Typography;

export function ProfitValue({ value, rate = false }: { value?: number | null; rate?: boolean }) {
  const amount = roundedMetric(value, rate ? 100 : 1);
  return amount === null ? '—' : <MetricValue value={amount} suffix={rate ? '%' : undefined} />;
}

interface Props {
  value: number;
  suffix?: string;
  precision?: number;
  prefix?: string;
}

export default function MetricValue({ value, suffix, precision = 2, prefix }: Props) {
	const safeValue = Number.isFinite(value) ? value : 0;
	const color = safeValue > 0 ? '#16c784' : safeValue < 0 ? '#ea3943' : '#8b949e';
	const sign = safeValue > 0 ? '+' : '';
	return (
		<Text style={{ color, fontWeight: 600, fontFamily: "'JetBrains Mono', monospace" }}>
			{prefix}
			{sign}
			{safeValue.toFixed(precision)}
			{suffix}
		</Text>
	);
}
