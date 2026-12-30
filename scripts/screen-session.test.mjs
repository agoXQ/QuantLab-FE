import assert from 'node:assert/strict';
import test from 'node:test';
import {
  changes,
  snapshot,
  reduceScreen,
  restoreSession,
} from '../src/features/research/screening/session.ts';

const input = {
  formula: 'C>O',
  date: '2025-01-03',
  profile: 'tdx_daily_v1',
  mode: 'filtered',
  manual: '',
  limit: 500,
  strategy: 7,
  version: 12,
  industry: '银行',
  exchange: 'SSE',
};
const last = {
  id: 5,
  runId: 'original',
  input: snapshot(input),
  data: { items: [{ stock_code: '600001' }] },
};
const success = { phase: 'success', error: '', last };

test('3.2 editing clears execution errors, retains the read-only batch, and requires success to promote', () => {
  const failed = reduceScreen(success, { type: 'fail', error: '原错误' });
  const edited = reduceScreen(failed, { type: 'edit', field: '公式' });
  assert.equal(edited.error, '');
  assert.equal(edited.phase, 'modified');
  assert.equal(edited.modified, '公式');
  assert.equal(restoreSession(edited).phase, 'modified');
  assert.equal(restoreSession(failed).error, '原错误');
  const running = reduceScreen(edited, { type: 'run' });
  for (const state of [failed, edited, running]) assert.equal(state.last, last);
  assert.equal(restoreSession(running).phase, 'modified');
  assert.equal(restoreSession({ last, error: '' }).phase, 'modified');
  const next = reduceScreen(running, { type: 'complete', result: { ...last, id: 6, data: { items: [] } } });
  assert.equal(next.phase, 'success');
  assert.deepEqual(next.last.data.items, []);
  assert.equal(restoreSession(next).phase, 'success');
});

test('3.2 only effective conditions are compared', () => {
  for (const key of [
    'formula',
    'profile',
    'date',
    'mode',
    'limit',
    'strategy',
    'version',
    'industry',
    'exchange',
  ]) {
    const edited = snapshot({ ...input, [key]: key === 'mode' ? 'manual' : 'other' });
    assert.notEqual(changes(last.input, edited).length, 0, key);
  }
  assert.deepEqual(changes(last.input, snapshot({ ...input, manual: '600001' })), []);
  assert.deepEqual(
    changes(snapshot({ ...input, mode: 'manual' }), snapshot({ ...input, mode: 'manual', manual: '600001' })),
    ['股票列表'],
  );
});
