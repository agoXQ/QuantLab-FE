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

test('pages preserve the first visible stock and clamp short lists', async () => {
  const { pageNumber, resizePage, stockSlice, pageNumbers } = await import('../src/utils/stocks.ts');
  assert.equal(stockRowCapacity(50000), 500);
  assert.equal(pageNumber('317', 586), 317);
  for (const raw of ['', '3.5', '-1', '0', '587', '2e1']) assert.equal(pageNumber(raw, 586), null);
  assert.equal(resizePage(317, 9, 13), 219);
  assert.deepEqual(pageNumbers(317, 586), [1, 316, 317, 318, 586]);
  assert.deepEqual(pageNumbers(1, 586), [1, 2, 3, 4, 586]);
  assert.deepEqual(pageNumbers(1, 4), [1, 2, 3, 4]);
  assert.deepEqual(pageNumbers(1, 1), [1]);
  const all = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.deepEqual(
    [1, 2, 3].flatMap((p) => stockSlice(all, p, 9).items),
    all,
  );
  assert.deepEqual(stockSlice(all, 4, 9), { page: 3, items: [19, 20], total: 20 });
  assert.deepEqual(
    stockSlice(
      all.filter((x) => x % 2 === 0),
      2,
      9,
    ).items,
    [20],
  );
  assert.deepEqual(stockSlice([], 4, 9), { page: 1, items: [], total: 0 });
});
