import { comparisonScope, compareVersions } from '../src/features/research/strategyDiff.ts';
import { diffText } from '../src/features/research/formulaDiff.ts';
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

const saved = (id, patch = {}) => ({
  id,
  strategy_id: 7,
  version_no: 'v2',
  can_view_formula: true,
  formula_text: 'MA(C,5)',
  buy_rule: '',
  sell_rule: '',
  risk_rule: '',
  rebalance_rule: '',
  position_rule: '',
  ...patch,
});
const joinParts = (parts) => parts.map((p) => p.text).join('');
const changedParts = (parts) => parts.filter((p) => p.changed).map((p) => p.text);
test('4.2 directory order, not version labels or page, drives choices', () => {
  const rows = [saved(90), saved(9), saved(5)];
  assert.deepEqual(comparisonScope(rows, 7, 90).pair, [9, 90]);
  assert.deepEqual(comparisonScope(rows, 7, 9).pair, [5, 9]);
  assert.deepEqual(comparisonScope(rows, 7, 5).pair, [5, 9]);
  for (const patch of [
    { can_view_formula: false, can_execute_strategy: true },
    { strategy_id: 8 },
    { formula_text: null },
    { risk_rule: undefined },
    { id: -1 },
    { can_view_formula: undefined },
  ])
    assert.equal(comparisonScope([rows[0], saved(12, patch)], 7, 90).pair, undefined);
  assert.equal(comparisonScope([...rows, saved(90)], 7, 90).pair, undefined);
  assert.equal(comparisonScope(rows, 7, 3).pair, undefined);
});
test('4.3 one count per category, directional changes and stored content only', () => {
  const x = saved(1),
    y = saved(2, { change_log: 'new', created_at: 100, version_no: 'v42', formula_profile: 'quantlab_v1' });
  assert.equal(compareVersions(x, y).counts.未变化, 8);
  const z = { ...y, ranking_rule: 'VOL' };
  assert.equal(compareVersions(x, z).counts.新增, 1);
  assert.equal(compareVersions(z, x).counts.移除, 1);
  assert.equal(compareVersions(x, { ...y, formula_profile: 'tdx_daily_v1' }).groups[7].status, '修改');
  assert.equal(compareVersions(x, { ...y, formula_profile: 'future' }).counts.未比较, 1);
  assert.equal(compareVersions(x, { ...y, formula_text: 'ma(C,5)' }).changed, 1);
});
const planV2 = {
  version: 2,
  entry_mode: 'signal',
  exit_mode: 'staged',
  buy_steps: [{ ratio: 0.5 }, { ratio: 0.5, expression: 'ADD' }],
  trim_steps: [{ ratio: 0.2, expression: 'TRIM' }],
  position_mode: 'equal',
  max_positions: 8,
  rebalance: 'weight',
  period: 'daily',
  freeze_drawdown: 0.1,
};
const planned = (id, patch = {}) =>
  saved(id, { buy_rule: 'BUY', sell_rule: 'SELL', trading_plan: { ...planV2, ...patch } });
test('4.4 plan steps, precise ratios, independent exit, period and account limits', () => {
  const x = planned(1);
  for (const [patch, name] of [
    [{ buy_steps: [{ ratio: 0.4 }, { ratio: 0.6, expression: 'ADD2' }] }, '买入'],
    [{ trim_steps: [{ ratio: 0.21, expression: 'OTHER' }] }, '卖出'],
    [{ max_positions: 9 }, '仓位'],
    [{ period: 'weekly' }, '调仓'],
    [{ freeze_drawdown: 0.1000000001 }, '风险'],
  ]) {
    const result = compareVersions(x, planned(2, patch));
    assert.equal(result.changed, 1);
    const group = result.groups.find((g) => g.status === '修改');
    assert.equal(group.name, name);
    const row = group.rows.find((r) => r.status === '修改');
    assert.notEqual(joinParts(row.before), joinParts(row.after));
  }
  assert.equal(compareVersions(x, { ...planned(2), sell_rule: 'EXIT' }).groups[3].status, '修改');
  const five = Array.from({ length: 5 }, (_, i) => ({ ratio: 0.2, expression: i ? 'ADD' + i : '' }));
  const group = compareVersions(x, planned(2, { buy_steps: five })).groups[2];
  assert.equal(group.rows.at(-1).label, '加仓 4 · 占单股预算');
  assert.equal(
    compareVersions(x, planned(2, { buy_steps: planV2.buy_steps.map((s) => ({ ...s, label: '描述' })) }))
      .changed,
    0,
  );
});
test('4.4 invalid plan cannot masquerade as removed parameters', () => {
  for (const patch of [
    { version: 3 },
    { unrecognized: 1 },
    { buy_steps: [null] },
    { trim_steps: [] },
    { trim_steps: [{ ratio: NaN }] },
    { buy_steps: [] },
  ]) {
    const data = compareVersions(planned(1), { ...planned(2, patch), buy_rule: 'NEW' });
    assert.equal(data.counts.未比较, 5);
    assert.equal(data.counts.移除, 0);
    assert.equal(data.groups[2].rows.length, 1);
    assert.equal(joinParts(data.groups[2].rows[0].after), 'NEW');
  }
});
test('4.5 original text, whitespace, whole tokens, stable reversal and repeated conditions', () => {
  const before = '均线: MA(C,5) >= 0.02 AND MA(C,5) < 1';
  const after = '均线: MA(C,10) <= 0.03 AND MA(C,5) < 1';
  const d = diffText(before, after);
  assert.deepEqual(changedParts(d.before), ['5', '>=', '0.02']);
  assert.deepEqual(changedParts(d.after), ['10', '<=', '0.03']);
  assert.equal(joinParts(d.before), before);
  assert.equal(joinParts(d.after), after);
  assert.equal(diffText('a\r\nb', 'a\nb').whitespace, false);
  assert(diffText('a \nb', 'a\t b').whitespace);
  const a = saved(1, { formula_text: 'A+A+B' }),
    b = saved(2, { formula_text: 'B+A+A' });
  assert.deepEqual(
    compareVersions(a, b).groups[0].rows[0].before,
    compareVersions(b, a).groups[0].rows[0].after,
  );
});
test('4.5 cell limit preserves anchors, original text and group counts', () => {
  const a = 'X+'.repeat(2000) + '\n唯一相同行\nA',
    b = 'Y-'.repeat(2000) + '\n唯一相同行\nB';
  const data = compareVersions(saved(1, { formula_text: a }), saved(2, { formula_text: b }), 4);
  const row = data.groups[0].rows[0];
  assert(row.coarse && data.cells <= 4);
  assert.equal(data.changed, 1);
  assert.equal(joinParts(row.before), a);
  assert.equal(joinParts(row.after), b);
  assert(!changedParts(row.before).join('').includes('唯一相同行'));
});
