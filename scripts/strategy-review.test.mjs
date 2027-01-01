import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, matchingReport, newest, rulesFor } from '../src/features/research/strategyReview.ts';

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
