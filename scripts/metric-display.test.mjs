import test from 'node:test';
import assert from 'node:assert/strict';
import { drawdownText, roundedMetric } from '../src/utils/metricDisplay.ts';

test('drawdown is an unsigned percentage, without clipping', () => {
  assert.equal(drawdownText(0.146), '14.60%');
  assert.equal(drawdownText(-0.146), '14.60%');
  assert.equal(drawdownText(1.02), '102.00%');
  for (const v of [0, undefined]) assert.equal(drawdownText(v), '0.00%');
});

test('distinguish omitted scalar zero, rounded zero, and invalid values', () => {
  for (const v of [undefined, 0, -0.004, 0.004]) assert.equal(roundedMetric(v), 0);
  assert.equal(roundedMetric(-0.00004, 100), 0);
  assert.equal(roundedMetric(-0.05, 100), -5);
  for (const v of [null, '0', NaN, Infinity, -Infinity]) {
    assert.equal(roundedMetric(v), null);
    assert.equal(drawdownText(v), '—');
  }
});
