import test from 'node:test';
import assert from 'node:assert/strict';
import { remember, recall, clearScreen } from '../src/features/research/screening/navigation.ts';

test('only the current user, source and latest run or history entry can restore', () => {
  const batch = { userId: 7, source: '/formulas/screener', key: 'original', last: { runId: 'B-A-C' } };
  remember(batch);
  assert.equal(recall(7, batch.source, 'B-A-C'), batch);
  assert.equal(recall(8, batch.source, 'B-A-C'), undefined);
  assert.equal(recall(7, batch.source + '?pool=watchlist', 'B-A-C'), undefined);
  assert.equal(recall(7, batch.source, undefined, 'original'), batch);
  remember({ ...batch, key: 'next', last: { runId: 'D' } });
  assert.equal(recall(7, batch.source, 'B-A-C'), undefined);
  assert.equal(recall(7, batch.source, undefined, 'original'), undefined);
  assert.equal(recall(7, batch.source, 'D').last.runId, 'D');
  clearScreen();
  assert.equal(recall(7, batch.source, 'D'), undefined);
});
