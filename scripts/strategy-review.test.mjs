import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVersion,
  matchingReport,
  newest,
  rulesFor,
  indexRuns,
  assetTrend,
} from '../src/features/research/strategyReview.ts';

test('1.3 reject ambiguous or invalid deep links', () => {
  const parse = (s) => parseVersion(new URLSearchParams(s));
  assert.equal(parse(''), undefined);
  assert.equal(parse('version_id=7'), 7);
  for (const value of ['', '1&version_id=1', '1e4', '0', '-1', '9007199254740992', '1.1', '0x12', '+2'])
    assert.equal(parse('version_id=' + value), null);
});
test('1.2 completed jobs first, then time and task, report matches all IDs', () => {
  const job = { id: 7, strategy_id: 9, version_id: 12, status: 'SUCCESS', finished_at: 11 };
  const summary = { ...job, job_id: 7, has_report: true, total_return: 0 };
  assert.equal(newest(job, { ...job, id: 10, status: 'RUNNING' }), job);
  assert.equal(newest(job, { ...job, id: 10, finished_at: 9 }), job);
  assert.equal(newest(job, { ...job, id: 10, status: 'COMPLETED' }).id, 10);
  assert.equal(newest(job, { ...job, id: 5, finished_at: 12 }).id, 5);
  for (const change of [{ job_id: 1 }, { strategy_id: 1 }, { version_id: 1 }, { has_report: false }])
    assert.equal(matchingReport(job, [{ ...summary, ...change }]), undefined);
  assert.equal(matchingReport(job, [summary]).total_return, 0);
  assert.equal(matchingReport({ ...job, status: 'RUNNING' }, [summary]), undefined);
});
const base = { can_view_formula: true, formula_text: 'C>O AND C>MA(C,20);' };
const full = {
  ...base,
  ranking_rule: 'score',
  buy_rule: 'buy',
  sell_rule: 'sell',
  position_rule: 'budget',
  rebalance_rule: 'rotate',
  risk_rule: 'risk',
};
const plan = {
  version: 2,
  entry_mode: 'signal',
  exit_mode: 'staged',
  buy_steps: [{ ratio: 0.4 }, { ratio: 0.35, expression: 'more' }, { ratio: 0.25, expression: 'last' }],
  trim_steps: [{ ratio: 0.3, expression: 'cut' }],
  position_mode: 'fixed',
  max_positions: 8,
  budget_ratio: 0.15,
  rebalance: 'rotate',
  period: 'weekly',
  freeze_drawdown: 0.1,
  liquidate_drawdown: 0.2,
};
test('3.1 all slots follow editor order, legacy conditions never split or augmented', () => {
  assert.deepEqual(
    rulesFor(full).map((r) => r.text),
    [base.formula_text, 'score', 'buy', 'sell', 'budget', 'rotate', 'risk'],
  );
  assert.deepEqual(rulesFor(base).filter(Boolean), [{ mode: 'Boolean', text: base.formula_text }]);
  assert.deepEqual(rulesFor({ ...base, trading_plan: { version: 3 } }), rulesFor(base));
  assert.deepEqual(rulesFor({ ...full, can_view_formula: undefined, trading_plan: plan }), []);
  assert.deepEqual(rulesFor({ ...base, formula_text: ' ' }).filter(Boolean), []);
});
test('3.1 preserves staged amounts, direct entry, independent sell and risk', () => {
  const [, , buy, sell, budget, rebalance, risk] = rulesFor({ ...full, trading_plan: plan });
  assert.deepEqual(
    buy.batches.map((b) => [b.name, b.ratio, b.text]),
    [
      ['首次建仓', '40%', 'buy'],
      ['加仓 1', '35%', 'more'],
      ['加仓 2', '25%', 'last'],
    ],
  );
  assert.equal(sell.text, 'sell');
  assert.deepEqual(sell.batches, [{ name: '减仓 1', ratio: '30%', text: 'cut' }]);
  assert.match(budget.note, /8.*15%/);
  assert.equal(budget.text, undefined);
  assert.equal(rebalance.text, 'rotate');
  assert.match(risk.note, /10%.*20%/);
  const direct = rulesFor({
    ...base,
    trading_plan: { ...plan, entry_mode: 'direct', buy_steps: [{ ratio: 1 }], exit_mode: 'external' },
  });
  assert.match(direct[2].note, /直接建仓/);
  assert(!direct[2].batches);
  assert.equal(direct[3].mode, '仅调仓或风控');
  assert.equal(direct[5].note, '每周');
});

test('per-job report: gateway zero, mismatch and ambiguous rows', () => {
  const task = { id: 269, strategy_id: 95, version_id: 109, status: 'COMPLETED', finished_at: 100 };
  const hit = { ...task, job_id: 269, has_report: true };
  const read = (summary) => indexRuns({ items: [task], summaries: [summary] }).reports.get(269)?.total_return;
  assert.equal(read(hit), 0);
  assert.equal(read({ ...hit, status: undefined }), undefined);
  assert.equal(read({ ...hit, total_return: null }), null);
  assert.equal(matchingReport(task, [hit])?.total_return, undefined);
  assert.equal(matchingReport(task, [{ ...hit, has_report: false }]), undefined);
  assert.equal(matchingReport(task, [{ ...hit, strategy_id: 94 }]), undefined);
  assert.equal(matchingReport(task, [hit, { ...hit, total_return: 0.12 }]), undefined);
  assert.equal(matchingReport(task, [{ ...hit, status: 'FAILED' }]), undefined);
});

test('latest completed task never borrows an older report, even when the page is truncated', () => {
  const task = { id: 12, strategy_id: 7, version_id: 24, status: 'COMPLETED', finished_at: 9 };
  const later = { ...task, id: 13, finished_at: 10 };
  const hit = { ...task, job_id: 12, has_report: true, total_return: -0.09 };
  const page = { items: [later, task, { ...later, id: 14, status: 'RUNNING' }], summaries: [hit] };
  const view = indexRuns(page);
  assert.deepEqual(view.versions.get(24), { count: 3, finished: 2, latest: later, report: undefined });
  assert.equal(view.reports.get(12).total_return, -0.09);
  const partial = indexRuns({ ...page, next_cursor: '10' });
  assert.equal(partial.versions.get(24).latest, undefined);
  assert.equal(partial.reports.size, 1);
  assert.equal(indexRuns({ ...page, summaries: [hit, hit] }).reports.size, 0);
});

test('trend requires matching completed reports with intact asset samples', () => {
  const task = {
    id: 269,
    strategy_id: 7,
    version_id: 24,
    status: 'COMPLETED',
    start_date: '2025-01-01',
    end_date: '2025-12-31',
  };
  const make = (spark) =>
    indexRuns({ items: [task], summaries: [{ ...task, job_id: 269, has_report: true, spark }] });
  for (const bad of [undefined, [], [1], [2, NaN, 4], [1, Infinity], ['1', 2], null])
    assert.equal(assetTrend(make(bad), 24), undefined);
  const data = make([42, 42]);
  assert.deepEqual(assetTrend(data, 24), { job: task, points: [42, 42] });
  assert.equal(assetTrend(data, 12), undefined);
  assert.equal(assetTrend(undefined, 24), undefined);
});
