import test from 'node:test';
import assert from 'node:assert/strict';
import { maxAffordableHands } from '../src/pages/trainingLimits.ts';
import { mergeBars, mergeOrders, terminal, trainingProgress } from '../src/pages/trainingSession.ts';

test('derive progress from the server stage, including last day and missing start', () => {
  const session = { bar_count: 30, current_bar_index: 118, current_stage: 'OPEN_STAGE' };
  const open = trainingProgress(session, 89);
  assert.equal(open.current, '第 30 天开盘');
  assert.equal(open.next, '今日收盘');
  for (const current_stage of [2, 'CLOSE_STAGE']) {
    const close = { ...session, current_stage };
    assert.equal(trainingProgress(close, 89).next, '本局结算');
    assert.equal(trainingProgress(close, 118).next, '第 2 天开盘');
    assert.equal(trainingProgress(close).current, '收盘');
    assert.equal(trainingProgress(close).next, '次日开盘');
  }
});

test('fee-inclusive lot limits respect minimum commission and cash boundary', () => {
  const fees = { min_commission: 5, buy_commission_rate: 0.0001 };
  assert.equal(maxAffordableHands(1000, 10, fees), 0);
  assert.equal(maxAffordableHands(1005, 10, fees), 1);
  assert.equal(maxAffordableHands(1005, 10, { ...fees, transfer_fee_rate: 0.0001 }), 0);
  assert.equal(maxAffordableHands(1005, 0, fees), 0);
});

test('late history cannot overwrite current bars or revive a cancelled order', () => {
  const current = { bar_index: 1, partial: false, close: 5 };
  assert.deepEqual(mergeBars([{ bar_index: 0 }, { bar_index: 1, partial: true }], [current]), [
    { bar_index: 0 },
    current,
  ]);
  assert.equal(mergeOrders([{ order_id: 'a', status: 1 }], [{ order_id: 'a', status: 3 }])[0].status, 3);
});

test('both numeric and string terminal statuses finish training', () => {
  for (const status of [4, 7, 'COMPLETED', 'BANKRUPT_SETTLED']) assert(terminal({ status }));
  for (const status of [2, 'RUNNING']) assert(!terminal({ status }));
});
