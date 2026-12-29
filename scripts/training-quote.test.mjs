import test from 'node:test';
import assert from 'node:assert/strict';
import { maxAffordableHands } from '../src/pages/trainingLimits.ts';
import { inspect, trainingQuotes } from '../src/components/trainingQuote.ts';

test('current opening and historical closes use the preceding revealed bar, not pct_change', () => {
  const bars = [17.39, 18.59, 18.3, 18.8].map((close, i) => ({
    bar_index: i + 317,
    open: 17.82,
    partial: i === 3,
    close,
    pct_change: 0.88,
  }));
  const read = trainingQuotes(bars);
  assert.equal(read(318).changePct.toFixed(2), '6.90');
  assert.equal(read(319).changePct.toFixed(2), '-1.56');
  assert.equal(read(319).price, 18.3);
  assert.equal(read(317).changePct, null);
  assert.equal(read().price, 17.82);
  assert.equal(read().changePct.toFixed(2), '-2.62');
  assert.deepEqual(read(320), read());
  assert.deepEqual(read(321), read());
  const closed = trainingQuotes([...bars.slice(0, 3), { ...bars.at(-1), partial: false }]);
  assert.equal(closed().price, 18.8);
});

test('zero index, gaps, invalid and missing closes never fabricate a change', () => {
  const first = { bar_index: 0, close: 10, pct_change: 1 };
  const next = { bar_index: 1, close: 11, pct_change: 1 };
  const last = { bar_index: 3, close: 13, pct_change: 1 };
  const read = trainingQuotes([first, next, last]);
  assert.equal(read(0).price, 10);
  assert.equal(read(0).changePct, null);
  assert.equal(read().changePct, null);
  assert.equal(trainingQuotes([next, last])(1).changePct, null);
  assert.equal(read(1).changePct.toFixed(2), '10.00');
  for (const close of [0, -1, undefined, NaN, Infinity]) {
    const missing = trainingQuotes([{ ...first, close }, next]);
    assert.equal(missing(0).price, null);
    assert.equal(missing().changePct, null);
  }
  assert.equal(trainingQuotes([{ ...first, partial: true }, next])().changePct, null);
  assert.equal(trainingQuotes([{ ...first, partial: true }, next])(0).price, null);
  assert.equal(trainingQuotes([])().price, null);
});

test('temporary movement, pinned board and stage reset stay distinct', () => {
  let cursor = { scope: 'A:320:open' };
  const move = (kind, barIndex, scope = cursor.scope) =>
    (cursor = inspect(cursor, scope, { kind, barIndex }));
  move('pin', 318);
  move('move', 319);
  assert.equal(cursor.hover, 319);
  assert.equal(cursor.pin, 318);
  const before = cursor;
  assert.equal(move('move', 319), before);
  move('leave');
  assert.equal(cursor.hover, undefined);
  assert.equal(cursor.pin, 318);
  move('pin', 318);
  assert.equal(cursor.pin, undefined);
  assert.equal(cursor.hover, undefined);
  move('pin', 0);
  move('leave', undefined, 'A:320:close');
  assert.equal(cursor.pin, undefined);
  move('pin', 318);
  move('move', 317, 'B:320:close');
  assert.equal(cursor.pin, undefined);
  move('pin', 319);
  move('reset');
  assert.equal(cursor.pin, undefined);
  assert.equal(cursor.hover, undefined);
});

test('historical reads leave the current quote and fee-inclusive buy limits unchanged', () => {
  const read = trainingQuotes([
    { bar_index: 318, close: 18.59 },
    { bar_index: 319, close: 18.3 },
    { bar_index: 320, open: 17.82, partial: true, close: 18.8 },
  ]);
  const stage = read();
  const fees = { buy_commission_rate: 0.0003, min_commission: 5 };
  assert.equal(read(318).source, 'history');
  assert.equal(read(319).price, 18.3);
  assert.deepEqual(read(), stage);
  assert.equal(stage.source, 'stage');
  assert.deepEqual(
    [0.5, 1].map((ratio) => maxAffordableHands(44945 * ratio, stage.price, fees)),
    [12, 25],
  );
});
