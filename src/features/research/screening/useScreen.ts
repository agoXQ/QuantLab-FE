import { uniqueKey } from '../hub';
import { useLayoutEffect, useRef, useReducer } from 'react';
import { formulaApi } from '@/api/formula';
import { ApiError } from '@/api/client';
import { diagnosticMessage } from '@/dsl/diagnostic';
import { changes, reduceScreen, restoreSession, type Session, type Snapshot } from './session';

function screenError(error: unknown, raw: string, submitted: string) {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : '请稍后重试';
  if (!error.status || error.status >= 500 || error.status === 408) return '选股服务暂时无法完成请求，请重试';
  if (error.status === 401) return '请重新登录后选股';
  if (error.status === 403) return '无权使用当前选股条件';
  if (error.reason === 'INVALID_SCREEN_DATE') return '请选择有效交易日';
  if (error.reason?.startsWith('FORMULA_PROFILE_')) return '当前公式口径不可用，请重新选择';
  return diagnosticMessage(raw, error.message, submitted);
}

export function useScreen(current: Snapshot, raw: string, restored?: Session, community?:{content_id:number;revision:string}) {
  const [state, dispatch] = useReducer(reduceScreen, restored, restoreSession);
  const { last, phase } = state;
  const lock = useRef(false);
  const seq = useRef(restored?.last?.id ?? 0);
  const previous = useRef({ input: current, raw });
  const diff = last ? changes(last.input, current) : [];
  const active = phase === 'success' && !!last && !diff.length;

  // A → B → A still invalidates the first request, even when the final snapshots match.
  useLayoutEffect(() => {
    const formulaChanged = previous.current.raw !== raw;
    if (!formulaChanged && !changes(previous.current.input, current).length) return;
    previous.current = { input: current, raw };
    ++seq.current;
    lock.current = false;
    dispatch({ type: 'edit', field: formulaChanged ? '公式' : '条件' });
  }, [current, raw]);
  useLayoutEffect(
    () => () => {
      ++seq.current;
    },
    [],
  );

  async function run(rejectDate: (date: string) => void) {
    if (lock.current) return;
    lock.current = true;
    const id = ++seq.current;
    dispatch({ type: 'run' });
    try {
      const { formula, profile, date, limit, mode, codes, exchange, industry } = current;
      const data = await formulaApi.screen({
        formula:community?raw:formula,
        community_source:community,
        formula_profile: profile,
        as_of_date: date,
        limit,
        universe_filter: mode === 'manual' ? { stock_codes: codes } : { exchange, industry },
      });
      if (id !== seq.current) return;
      if (data.formula_profile !== profile) throw Error('选股返回的口径与所选口径不一致');
      dispatch({
        type: 'complete',
        result: { id, runId: uniqueKey(), input: current, data },
      });
    } catch (e) {
      if (id !== seq.current) return;
      if (e instanceof ApiError && e.status === 400 && e.reason === 'INVALID_SCREEN_DATE') {
        rejectDate(current.date);
      }
      dispatch({ type: 'fail', error: screenError(e, raw, current.formula) });
    } finally {
      if (id === seq.current) lock.current = false;
    }
  }
  return { run, ...state, pending: phase === 'running', diff, active };
}
