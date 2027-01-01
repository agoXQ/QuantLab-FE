import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, overlay, percent } from '../src/features/research/trendModel.ts';
import { indexRuns, trendSource } from '../src/features/research/strategyReview.ts';
const job = {
  id: 269,
  version_id: 24,
  user_id: 71,
  strategy_id: 7,
  status: 'COMPLETED',
  start_date: '2019-12-01',
  end_date: '2020-12-31',
  initial_capital: 1000000,
  benchmark: '000300',
};
function model(values, dd = 0.25, dates = []) {
  return analyze(job, {
    job_id: 269,
    total_return: 0.17,
    max_drawdown: dd,
    equity_curve: values.map((v, i) => ({ total_asset: v, trade_date: dates[i] ?? '2020-01-0' + (i + 1) })),
  });
}
test('2.1 latest needs unique matching summary but no sampling', () => {
  const s = { ...job, job_id: 269, has_report: true, total_return: 0 };
  const old = { ...job, id: 11 };
  const source = (summaries) =>
    trendSource(indexRuns({ items: [old, job], summaries: [...summaries, { ...s, job_id: 11 }] }), 24);
  for (const list of [
    [],
    [s, s],
    [{ ...s, version_id: 12 }],
    [{ ...s, status: 'FAILED' }],
    [{ ...s, has_report: false }],
  ])
    assert.equal(source(list), undefined);
  assert.equal(source([s]).job.id, 269);
  assert.equal(source([s]).summary.total_return, 0);
});
test('3.1 directional intervals, ties, flat and zero', () => {
  const t = model([100, 120, 90, 117]);
  assert.deepEqual([t.high, t.low, t.recovered], [1, 2, undefined]);
  assert.deepEqual(t.rise, { start: 2, end: 3, rate: 0.3, delta: 27, days: 1 });
  assert.deepEqual(t.fall, { start: 1, end: 2, rate: -0.25, delta: -30, days: 1 });
  for (const v of [
    [100, 120, 90, 108],
    [0.1, 0.12, 0.09, 0.108],
    [1e-8, 1.2e-8, 9e-9, 1.08e-8],
  ])
    assert.equal(model(v).rise.end, 1);
  assert.equal(model([100, 100, 120, 120], 0).rise.start, 0);
  assert.equal(model([100, 100, 120, 120], 0).high, 2);
  assert.equal(model([0, 0], 0).hasBase, false);
  assert.equal(model([0, 0], 0).endDrawdown, undefined);
  assert.equal(model([120, 0, 100], 1).fall.rate, -1);
  assert.equal(model([120, 0, 100], 1).rise, undefined);
  assert.equal(model([120, 120], 0).rise, undefined);
  assert.equal(model([120, 90], 0.25).rise, undefined);
  assert.equal(model([100, 120], 0).fall, undefined);
});
test('3.1 reject corrupt series, isolate report disagreement', () => {
  for (const v of [[1], [1, NaN], [1, Infinity], [1, null], [1, -2]]) assert.equal(model(v), undefined);
  for (const d of ['2020-01-01', '2019-12-31', '2020-02-30', '2021-01-01', '2020-1-2'])
    assert.equal(model([1, 2], 0, ['2020-01-01', d]), undefined);
  const t = model([100, 120, 90, 117], 0.18);
  assert(t.mismatch && t.rise && !t.fall);
  assert.equal(percent(t.endDrawdown), '-2.50%');
});
test('3.2 recovery uses calendar days after trough and first crossing', () => {
  const dates = ['2020-01-02', '2020-01-05', '2020-01-06', '2020-01-08', '2020-01-09'];
  const t = model([120, 90, 119, 120, 121], -0.25, dates);
  assert.deepEqual([t.fall.days, t.recoveryDays, t.recovered, t.endDrawdown], [3, 3, 3, 0]);
  assert.equal(model([120, 90, 119], 0.25, dates).recovered, undefined);
  assert.equal(model([120, 90, 120], 0.25, ['2019-12-31', '2020-01-01', '2020-02-01']).recoveryDays, 31);
});
test('4.1/4.2 align by date only and never carry prices', () => {
  const t = model([100, 120, 90, 117]);
  const points = t.points.map((p, i) => ({ trade_date: p.trade_date, close: i === 0 ? 4000 : 4400 }));
  const line = (ps) => overlay(job, t, 'market', { ...job, status: 'ok', code: '000300.SH', points: ps });
  assert.deepEqual(line([points[0], points[2]]).values, [1000000, null, 1100000, null]);
  assert.equal(line(points.slice(1)).values.length, 0);
  assert.equal(line([...points, points[3]]).values.length, 0);
  assert.equal(overlay(job, t, 'off').values.length, 0);
  assert.deepEqual(overlay(job, t, 'cash').values, Array(4).fill(1e6));
  for (const mode of ['cash', 'market'])
    assert.equal(overlay({ ...job, initial_capital: 0 }, t, mode).values.length, 0);
});
