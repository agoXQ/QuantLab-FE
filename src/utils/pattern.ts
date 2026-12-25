export const selection = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
export const limits = (count: number) => count >= 10 && count <= 60;
export function normalize(series: number[]) {
  const min = Math.min(...series),
    range = Math.max(...series) - min;
  return series.map((v) => (range ? (v - min) / range : 0.5));
}

export function barIndex(offset: number, width: number, count: number) {
  return Math.min(count - 1, Math.max(0, Math.floor((offset / width) * count)));
}

export function canPublish(request: AbortController, current: AbortController | null) {
  return request === current && !request.signal.aborted;
}

export type FactorCoverage = {
  sample: boolean;
  factor_source?: string;
  covered?: number;
  total?: number;
  snapshot?: string;
};

export function coverageLabel(data: FactorCoverage) {
  if (!data.sample && data.factor_source === 'daoshare') return 'Daoshare 前复权';
  if (data.sample || data.factor_source !== 'baostock' || data.covered == null || data.total == null) return '';
  return `BaoStock 前复权 · 当日因子覆盖 ${data.covered} / ${data.total} 只 · 暂未覆盖北交所`;
}
