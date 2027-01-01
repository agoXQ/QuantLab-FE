import test from 'node:test';
import assert from 'node:assert/strict';
import * as hub from '../src/features/research/hub.ts';
import { readFileSync } from 'node:fs';
const file = (name) => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
test('strategy version labels keep IDs distinct and names intact', () => {
  for (const value of [1, '1', 'v1', 'V1', 'vv1']) assert.equal(hub.versionLabel(value, 42), 'v1');
  for (const value of ['v12', 'value-A', 'V2-beta', 'my-v3']) assert.equal(hub.versionLabel(value, 42), value);
  assert.equal(hub.versionLabel('', 42), '版本 #42');
  assert.equal(hub.versionLabel(undefined), '—');
  assert.equal(hub.versionLabel(null, 0), '—');
});
test('1.1 navigation and retained filters', () => {
  const layout = file('components/AppLayout.tsx');
  assert.match(layout, /strategies: .*label: '策略中心'/);
  assert.match(layout, /策略研究/);
  assert.ok(!layout.includes('navItems.formulas'), '公式库不再占用全局导航');
  assert.ok(layout.includes('aria-label="研究模块切换"'), '共享顶栏切换');
  assert.deepEqual(
    hub.tabs.map((t) => t[1]),
    ['我的策略', '策略广场', '回测记录', '回测对比'],
  );
  assert.equal(hub.initialTab(null, true), 'mine');
  assert.equal(hub.initialTab(null, false), 'square');
  assert.equal(hub.legacy('portfolios', '?q=foo'), '/strategies?q=foo&tab=mine&kind=portfolio');
  assert.equal(hub.legacy('backtests', ''), '/strategies?tab=runs');
});
test('1.3 public boundary, last page and empty', () => {
  assert.equal(typeof hub.pageSlice, 'function');
  assert.deepEqual(hub.pageSlice(2, 7, [1, 2, 3, 4]), { page: 2, pages: 3, examples: [1, 2, 3] });
  assert.deepEqual(hub.pageSlice(3, 7, [1, 2, 3, 4]).examples, [4]);
  assert.equal(hub.pageSlice(3, 10, []).page, 2);
  assert.equal(hub.pageSlice(3, 0, []).page, 1);
});
test('1.4 matching slot only and no mutation', () => {
  assert.equal(typeof hub.insertRule, 'function');
  const original = { formula_text: 'X', buy_rule: 'A' };
  assert.deepEqual(hub.insertRule(original, 'buy_rule', 'B'), { formula_text: 'X', buy_rule: 'B' });
  assert.equal(original.buy_rule, 'A');
  assert.throws(() => hub.insertRule(original, 'id', '1'));
});
test('2.3 exact allocation', () => {
  assert.equal(typeof hub.equalWeights, 'function');
  assert.deepEqual(hub.equalWeights(3), [333334, 333333, 333333]);
  assert.equal(
    hub.equalWeights(7).reduce((a, b) => a + b),
    1000000,
  );
  assert.match(file('pages/PortfolioEditor.tsx'), /组合回测/);
});
test('2.5 version-specific cards', () => {
  assert.equal(typeof hub.assetKey, 'function');
  assert.notEqual(hub.assetKey({ kind: 'strategy', id: 1 }), hub.assetKey({ kind: 'portfolio', id: 1 }));
  assert.match(file('pages/StrategyList.tsx'), /<StrategyCard/);
  assert.match(file('features/research/StrategyCard.tsx'), /当前版本未回测/);
});
test('3.1 late running event cannot replace finished job', () => {
  assert.equal(typeof hub.mergeRuns, 'function');
  const j = { id: 3, status: 'COMPLETED', version_id: 4 };
  assert.deepEqual(hub.mergeRuns([j], [{ ...j, status: 'RUNNING' }]), [j]);
});
test('3.2 selection and comparability', () => {
  assert.equal(typeof hub.differences, 'function');
  const j = {
    start_date: '2025-01-01',
    end_date: '2025-12-31',
    benchmark: 'x',
    initial_capital: 100,
    commission_rate: 0,
    slippage_rate: 0,
    tax_rate: 0,
  };
  assert.equal(hub.differences(j, j).length, 0);
  assert.equal(hub.differences(j, { ...j, initial_capital: 200, benchmark: 'y' }).length, 2);
  assert.ok(hub.differences({}, {}).length);
});
