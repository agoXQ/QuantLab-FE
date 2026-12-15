import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockRowCapacity, stockListOrigin, stockQuotePath, uniqueSecurities } from '../src/utils/stocks.ts';

test('only stock directory supplies a search, watchlist monitor supplies scope', () => {
  assert.deepEqual(stockListOrigin('/markets/stocks?view=watchlist&q=%E9%93%B6%E8%A1%8C'), {
    view: 'watchlist',
    search: '银行',
  });
  assert.deepEqual(stockListOrigin('/markets/watchlist?q=abc'), { view: 'watchlist', search: '' });
  for (const path of ['/markets/sectors/20?view=watchlist', '/formulas/screener?q=abc', '/markets']) {
    assert.deepEqual(stockListOrigin(path), { view: 'market', search: '' });
  }
});
test('preserve date and unique order across overlapping pages', () => {
  assert.equal(stockQuotePath('000001', '2026-12-14'), '/markets/000001?date=2026-12-14');
  const a = { stock_code: '000001' },
    b = { stock_code: '600000' };
  assert.deepEqual(uniqueSecurities([{ items: [a, b] }, { items: [a] }]), [a, b]);
});
test('complete row capacity respects exact boundaries', () => {
  assert.deepEqual([0, 45, 46, 91.9, 92, 459, 460, 461].map(stockRowCapacity), [1, 1, 1, 1, 2, 9, 10, 10]);
});
