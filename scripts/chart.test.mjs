import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/indicators/stockIndicators.ts';
const bars = Array.from({ length: 160 }, (_, i) => ({
  bar_index: i,
  close: i + 1,
  high: i + 1,
  low: i + 1,
  volume: 100,
}));
const value = (id, i = 159, b = bars) => m.chartDefinitions?.[id]?.calculate(b)[0].values[i];
test('1.1 ordered unique panes, old preference and explicit zero', () => {
  assert.deepEqual(m.readPanes?.(null, 'rsi'), ['volume', 'rsi']);
  assert.deepEqual(m.readPanes([], 'macd'), []);
  assert.deepEqual(m.resizePanes(['rsi'], 4), ['rsi', 'volume', 'macd', 'kdj']);
  assert.deepEqual(m.resizePanes(['rsi'], 5), ['rsi']);
  assert.deepEqual(m.readPanes(['macd', 'macd']), ['volume']);
});
test('1.2 classic sample', () => {
  assert.equal(value('obv'), 15900);
  assert.equal(value('cci', 12), null);
  assert.ok(Math.abs(value('cci') - 6.5 / (0.015 * 3.5)) < 1e-6);
  assert.ok(Math.abs(value('bias') - 250 / 157.5) < 1e-6);
  assert.ok(Math.abs(value('roc') - 1200 / 148) < 1e-6);
});
test('2.1 frozen breakout, relative volume and efficiency', () => {
  assert.equal(value('efficiency'), 100);
  assert.equal(value('rhythm'), 1);
  assert.ok(Math.abs(value('breakout', 21) - 10) < 1e-6);
  assert.equal(value('breakout', 21), value('breakout', 21, bars.slice(0, 22)));
});
test('2.2 volatility rank, spread and drawdown', () => {
  assert.equal(value('drawdown'), 0);
  assert.equal(value('spread'), (7.5 / 160) * 100);
  assert.equal(value('squeeze', 128), null);
  assert.ok(value('squeeze') > 0);
});
const ctx = [
  {
    values: {
      elg: 20,
      lg: 5,
      sm: -1,
      md: -24,
      buy: 80,
      sell: 20,
      ma5: 60,
      relative: 5,
      c15: 10,
      c50: 12,
      c85: 13,
      winner: 70,
      margin: 100,
      turnover: 3,
      pe: 20,
      pb: 2,
      up: 3,
      down: 1,
      net_amount_rate: 12,
    },
    events: [
      { kind: 'limit', open_times: 2 },
      { kind: 'top', net_amount: 55 },
    ],
  },
];
const sample = (id, rows = ctx) => m.externalSeries?.(id, rows, 1)[0].values.at(-1);
test('3.2 context invalidation and missing points', () => {
  assert.equal(sample('flow', [{ values: {} }]), null);
  assert.equal(m.contextGroups?.(['chips', 'winner'], true).join(','), 'board,chips');
});
test('3.4 market breadth and relative', () => {
  assert.equal(sample('breadth'), 60);
  assert.equal(sample('relative'), 5);
});
test('3.5 flow and percentiles', () => {
  assert.equal(sample('flow'), 20);
  assert.equal(sample('pressure'), 60);
  assert.equal(sample('turnover', Array(120).fill(ctx[0])), 100);
  assert.equal(sample('valuation', Array(119).fill(ctx[0])), null);
});
test('3.6 sector flow and sentiment', () => {
  assert.equal(sample('sentiment'), 50);
  assert.equal(sample('resonance'), 12);
});
test('4.2 chips, winner, margin', () => {
  assert.equal(sample('chips'), 25);
  assert.equal(sample('winner'), 70);
  assert.equal(sample('margin'), 100);
});
test('4.3 sparse events', () => {
  assert.equal(sample('limit'), 2);
  assert.equal(sample('top'), 55);
  assert.equal(sample('top', [{ values: {}, events: [] }]), null);
});
test('4.4 catalogue coverage', () => {
  assert.equal(new Set(m.paneKeys).size, 29);
  for (const id of m.externalIds) assert.ok(m.externalSeries?.(id, ctx, 1).length);
});
test('unchanged recursive values after prepending history', () => {
  for (const id of ['obv', 'macd', 'kdj', 'rsi', 'atr', 'breakout']) {
    const before = m.calculateIndicator(m.chartDefinitions[id], bars.slice(37));
    const after = m.anchoredSeries?.(id, bars, 37) ?? m.calculateIndicator(m.chartDefinitions[id], bars);
    before.forEach((line, j) =>
      line.values.forEach((v, i) => assert.equal(after[j].values.get(i), v, id + ' at ' + i)),
    );
    if (id === 'obv') assert.equal(after[0].values.get(36), -100);
  }
});
