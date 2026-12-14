import { apiClient } from './client';

export const benchmarks: Record<string, string> = {
  '000001.SH': '上证指数',
  '000300.SH': '沪深300',
  '000905.SH': '中证500',
  '000852.SH': '中证1000',
};
export type Metric = 'above' | 'high' | 'low';
export interface Row {
  period: number;
  eligible: number;
  excluded: Record<'halt' | 'short' | 'gap' | 'factor', number>;
  above: number | null;
  pct: number | null;
  delta_pp: number | null;
  high?: number | null;
  low?: number | null;
  reason: string;
}
export function membershipNote(date: string, source?: string | null) {
  return source && source < date ? '成分近似 · 名单截至 ' + source : '';
}

interface Point {
  membership_date?: string | null;
  date: string;
  summary: Row[];
  status: string;
  reason: string;
}
export interface Report extends Point {
  snapshot: string;
  as_of: string;
  series: Point[];
  benchmarks: Record<string, Record<string, number>>;
}
export interface Input {
  date: string;
  scope: string;
  code?: string;
  guest_codes?: string[];
}
export interface Selection {
  metric: Metric;
  period: number;
  page: number;
  snapshot: string;
}
interface Page {
  membership_date?: string | null;
  total: number;
  page: number;
  page_size: number;
  items: { code: string; name: string; close: number; reference: number }[];
}
export const overview = (input: Input, signal: AbortSignal) =>
  apiClient.post<Report>('/markets/breadth', input, { signal }).then((r) => r.data);
export const details = (input: Input, selection: Selection, signal: AbortSignal) =>
  apiClient
    .post<Page>('/markets/breadth/details', { ...input, ...selection }, { signal })
    .then((r) => r.data);
