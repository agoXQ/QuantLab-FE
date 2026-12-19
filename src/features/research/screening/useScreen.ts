import { uniqueKey } from '../hub';
import { useRef, useReducer } from 'react';
import { formulaApi, type ScreenResult } from '@/api/formula';
import { changes, type Snapshot } from './session';
export type Completed = { runId: string; id: number; input: Snapshot; data: ScreenResult };
type Session = { last?: Completed; error: string; pending: boolean };
type Event = { type: 'run' } | { type: 'complete'; result: Completed } | { type: 'fail'; error: string };
function reduce(state: Session, event: Event): Session {
  switch (event.type) {
    case 'run':
      return { ...state, pending: true, error: '' };
    case 'complete':
      return { pending: false, last: event.result, error: '' };
    case 'fail':
      return { ...state, pending: false, error: event.error };
  }
}
export function useScreen(current: Snapshot, restored?: Pick<Session, 'last' | 'error'>) {
  const [{ last, error, pending }, dispatch] = useReducer(reduce, {
    pending: false,
    error: restored?.error ?? '',
    last: restored?.last,
  });
  const lock = useRef(false);
  const seq = useRef(restored?.last?.id ?? 0);
  const diff = last ? changes(last.input, current) : [];
  const active = !!last && !error && !pending && !diff.length;
  async function run(rejectDate: (date: string) => void) {
    if (lock.current) return;
    lock.current = true;
    const id = ++seq.current;
    dispatch({ type: 'run' });
    try {
      const { formula, profile, date, limit, mode, codes, exchange, industry } = current;
      const data = await formulaApi.screen({
        formula,
        formula_profile: profile,
        as_of_date: date,
        limit,
        universe_filter: mode === 'manual' ? { stock_codes: codes } : { exchange, industry },
      });
      if (data.formula_profile !== profile) throw Error('选股返回的口径与所选口径不一致');
      dispatch({
        type: 'complete',
        result: { id, runId: uniqueKey(), input: current, data },
      });
    } catch (e) {
      if (e instanceof Error && 'reason' in e && e.reason === 'INVALID_SCREEN_DATE') rejectDate(current.date);
      dispatch({ type: 'fail', error: e instanceof Error ? e.message : '请稍后重试' });
    } finally {
      lock.current = false;
    }
  }
  return { run, pending, error, last, diff, active };
}
