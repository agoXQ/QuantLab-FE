import test from 'node:test';
import assert from 'node:assert/strict';
import { selection, normalize, limits, barIndex, canPublish } from '../src/utils/pattern.ts';
test('frame and reverse drag', () => {
  assert.deepEqual(selection(60, 31), [31, 60]);
  for (const n of [9, 10, 60, 61]) assert.equal(limits(n), n === 10 || n === 60);
});
test('normalized overlays preserve flat lines and prices of different magnitudes', () => {
  assert.deepEqual(normalize([2, 2]), [0.5, 0.5]);
  assert.deepEqual(normalize([10, 11, 12]), normalize([20, 22, 24]));
});

import { meetsBudget } from './pattern-budget.mjs';
test('clamp a captured drag outside either chart edge', () => {
  assert.equal(barIndex(-1, 800, 120), 0);
  assert.equal(barIndex(800, 800, 120), 119);
  assert.equal(barIndex(400, 800, 120), 60);
});
test('superseded and cancelled requests cannot publish data or errors', () => {
  const old = new AbortController();
  const active = new AbortController();
  assert.equal(canPublish(old, active), false);
  assert.equal(canPublish(active, active), true);
  active.abort();
  assert.equal(canPublish(active, active), false);
});
test('P95 gate rejects a second slow observation or a partial run', () => {
  const timings = Array(28).fill(2400);
  assert.equal(meetsBudget([...timings, 5001, 6000]), false);
  assert.equal(meetsBudget([...timings, 5000, 6000]), true);
  assert.equal(meetsBudget(timings), false);
});

import * as pattern from '../src/utils/pattern.ts';
test('formal coverage identifies its scope and never labels samples as verified', () => {
  const data = { factor_source: 'baostock', covered: 5030, total: 5579, sample: false };
  assert.match(pattern.coverageLabel?.(data) ?? '', /BaoStock.*5030.*5579.*北交所/);
  assert.equal(pattern.coverageLabel({ ...data, sample: true }), '');
  assert.equal(pattern.coverageLabel({ sample: false }), '');
});
