import type { ScreenResult } from '@/api/formula';
import { parseStockCodes } from '../../../utils/stocks.ts';
import type { FormulaProfile } from '../../../dsl/profile';
type Conditions = {
  formula: string;
  profile: FormulaProfile;
  date: string;
  limit: number;
  strategy: number;
  version: number;
  mode: 'manual' | 'filtered';
  manual: string;
  exchange?: string;
  industry?: string;
};
export function snapshot(c: Conditions) {
  const { profile, date, limit, mode, strategy, version } = c;
  const manual = mode === 'manual';
  const pool = manual ? parseStockCodes(c.manual) : [];
  return {
    formula: c.formula.trim(),
    profile,
    date,
    limit,
    mode,
    strategy,
    version,
    exchange: manual ? undefined : c.exchange,
    industry: manual ? undefined : c.industry,
    manual: pool.join(' '),
    codes: pool.slice(0, limit),
    ignored: Math.max(0, pool.length - limit),
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
export function changes(a: Snapshot, b: Snapshot) {
  const labels = {
    formula: '公式',
    date: '交易日',
    profile: '口径',
    mode: '股票池',
    strategy: '策略',
    version: '版本',
    exchange: '交易所',
    industry: '行业',
    manual: '股票列表',
    limit: '上限',
  };
  return (Object.keys(labels) as Array<keyof typeof labels>).filter((k) => a[k] !== b[k]).map((k) => labels[k]);
}

export type Completed = { runId: string; id: number; input: Snapshot; data: ScreenResult };
export type Session = {
  last?: Completed;
  phase: 'idle' | 'running' | 'modified' | 'failed' | 'success';
  error: string;
  modified?: '公式' | '条件';
};
type Event =
  | { type: 'edit'; field: '公式' | '条件' }
  | { type: 'run' }
  | { type: 'complete'; result: Completed }
  | { type: 'fail'; error: string };

export function restoreSession(restored?: Session): Session {
  if (!restored) return { phase: 'idle', error: '' };
  const { last, phase, error, modified } = restored;
  if (phase === 'failed' || phase === 'success' || phase === 'modified') return { last, phase, error, modified };
  // An unfinished run cannot resume after leaving the page.
  return { last, phase: 'modified', error: '' };
}

export function reduceScreen(state: Session, event: Event): Session {
  const { last } = state;
  switch (event.type) {
    case 'edit':
      return state.phase === 'idle' ? state : { last, phase: 'modified', error: '', modified: event.field };
    case 'run':
      return { last, phase: 'running', error: '' };
    case 'complete':
      return { last: event.result, phase: 'success', error: '' };
    case 'fail':
      return { last, phase: 'failed', error: event.error };
  }
}
