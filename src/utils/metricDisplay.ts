// Only use this for fields on an existing record. Proto3 omits scalar zeroes.
export function roundedMetric(value: number | null = 0, scale = 1): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value * scale)) return null;
  const rounded = Number((value * scale).toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

export function drawdownText(value?: number | null) {
  const percent = roundedMetric(value, 100);
  return percent === null ? '—' : Math.abs(percent).toFixed(2) + '%';
}
