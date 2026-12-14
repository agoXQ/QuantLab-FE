import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot } from '../src/features/research/screening/session.ts';
const c = {
  formula: ' C>O ',
  date: '2026-12-11',
  profile: 'tdx_daily_v1',
  mode: 'manual',
  manual: Array.from({ length: 550 }, (_, i) => String(600000 + i)).join(' '),
  limit: 500,
  strategy: 7,
  version: 12,
};
test('1.1 ordered pool, active conditions only', () => {
  const s = snapshot(c);
  assert.equal(s.ignored, 50);
  assert.equal(s.codes.length, 500);
  assert.deepEqual(snapshot({ ...c, manual: c.manual + ' 600000', keyword: 'ignore', industry: 'ignore' }), s);
  for (const key of ['formula', 'date', 'profile', 'mode', 'strategy', 'version', 'manual', 'limit'])
    assert.notDeepEqual(snapshot({ ...c, [key]: typeof c[key] === 'number' ? 1 : 'other' }), s);
  assert.equal(s.formula, 'C>O');
});
import { recent, tasks } from '../src/features/research/workspace/project.ts';
test('4.1 drafts win and activity precedes completion', () => {
  const rows = recent(
    [
      { strategyId: 1, updatedAt: 2, draftId: 'a' },
      { strategyId: 1, updatedAt: 3, draftId: 'b' },
    ],
    [{ id: 1 }, { id: 2 }],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].drafts[0].draftId, 'b');
  assert.deepEqual(
    tasks(
      ['FAILED', 'CANCELLED', 'COMPLETED', 'QUEUED', 'RUNNING'].map((status, id) => ({
        id,
        status,
        created_at: 7,
      })),
    ).map((j) => j.id),
    [4, 3, 2],
  );
});
