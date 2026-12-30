// The version number is a label. Only pass an ID already visible to this user.
export function versionLabel(raw?: string | number | null, visibleId?: number) {
  const text = String(raw ?? '');
  if (!text.trim()) return visibleId && visibleId > 0 ? '版本 #' + visibleId : '—';
  return text.replace(/^v*(\d+)$/i, 'v$1');
}

export const tabs = [
  ['mine', '我的策略'],
  ['square', '策略广场'],
  ['runs', '回测记录'],
  ['compare', '回测对比'],
] as const;
export function initialTab(value: string | null, logged: boolean) {
  return tabs.find(([key]) => key === value)?.[0] ?? (logged ? 'mine' : 'square');
}
export function legacy(path: string, search: string) {
  const p = new URLSearchParams(search);
  p.set('tab', path === 'portfolios' ? 'mine' : 'runs');
  if (path === 'portfolios') p.set('kind', 'portfolio');
  return '/strategies?' + p;
}
export const pageSize = 5;
export function pageSlice<T>(requested: number, total: number, extra: T[]) {
  const pages = Math.max(1, Math.ceil((total + extra.length) / pageSize)),
    page = Math.min(Math.max(requested, 1), pages);
  const start = (page - 1) * pageSize - total;
  return { page, pages, examples: extra.slice(Math.max(0, start), Math.max(0, start + pageSize)) };
}
export function insertRule(rules: Record<string, string>, field: string, text: string) {
  if (
    ![
      'formula_text',
      'ranking_rule',
      'buy_rule',
      'sell_rule',
      'position_rule',
      'rebalance_rule',
      'risk_rule',
    ].includes(field)
  )
    throw new Error('公式类型无效');
  return { ...rules, [field]: text };
}
export function equalWeights(n: number) {
  return Array.from({ length: n }, (_, i) => Math.floor(1000000 / n) + Number(i < 1000000 % n));
}
export const assetKey = (o: { kind: string; id: number }) => o.kind + ':' + o.id;
export function mergeRuns<T extends { id: number; status: string; version_id: number }>(
  prev: T[],
  incoming: T[],
) {
  const old = new Map(prev.map((j) => [j.id, j]));
  return incoming.map((j) => {
    const last = old.get(j.id);
    return last &&
      last.version_id === j.version_id &&
      ['COMPLETED', 'CANCELLED', 'FAILED'].includes(last.status) &&
      ['QUEUED', 'RUNNING', 'CREATED'].includes(j.status)
      ? last
      : j;
  });
}
const criteria = {
  start_date: '开始日期',
  end_date: '结束日期',
  benchmark: '基准',
  initial_capital: '初始资金',
  commission_rate: '佣金',
  slippage_rate: '滑点',
  tax_rate: '税率',
};
export function differences(a: Partial<Record<keyof typeof criteria, unknown>>, b: typeof a) {
  return (Object.keys(criteria) as (keyof typeof criteria)[])
    .filter((k) => a[k] == null || a[k] === '' || a[k] !== b[k])
    .map((k) => criteria[k]);
}
export function uniqueKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0'),
  ).join('');
}
