import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { locatedPage } from './stock-location-fixture.mjs';

const stocks = Array.from({ length: 20 }, (_, i) => ({
  stock_code: '002' + String(i + 1).padStart(3, '0'),
  stock_name: '深股' + i,
  exchange: 'SZSE',
}));
const sh = { stock_code: '600232', stock_name: '沪股002', exchange: 'SSE' };
const all = [sh, ...stocks.slice(0, 9), { ...sh, stock_code: '600233' }, ...stocks.slice(9)];
const first = stocks.slice(0, 9).map((s) => s.stock_code);
const deep = { scope: 'SZSE/002', exchange: 'SZSE', keyword: '002', filterRevision: 1 };
let server, browser;
before(async () => {
  server = await createServer({
    cacheDir: 'node_modules/.vite-scope',
    server: { port: 0, host: '127.0.0.1' },
  });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function setup(t, initial = {}, items = stocks) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] });
  t.after(() => page.close());
  page.setDefaultTimeout(6000);
  const state = { calls: [], items };
  await page.route('**/scope-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<div id="root"></div><script type="module" src="/scripts/stock-scope-fixture.mjs"></script>',
    }),
  );
  await page.route('**/api/v1/markets/securities?*', async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const query = Object.fromEntries(q);
    state.calls.push(query);
    if (state.fail) return route.fulfill({ status: 503, body: 'unavailable' });
    const rows = state.items.filter(
      (s) =>
        (!query.exchange || s.exchange === query.exchange) &&
        (s.stock_code + s.stock_name).includes(query.keyword || ''),
    );
    const page = Number(query.page);
    const size = Number(query.page_size);
    const result = query.anchor_code
      ? locatedPage(rows, q)
      : { items: rows.slice((page - 1) * size, page * size), total: rows.length, page, page_size: size };
    if (!state.legacy && query.exchange) result.applied_exchange = query.exchange;
    await state.intercept?.(result, query);
    await route.fulfill({ json: { code: 0, data: result } });
  });
  await page.addInitScript(
    (options) => {
      window.initialList = options;
    },
    {
      scope: 'all',
      code: '002012',
      ready: true,
      keyword: '',
      size: 9,
      filterRevision: 0,
      ...initial,
    },
  );
  await page.goto('/scope-test');
  const read = () => page.evaluate(() => window.snapshot);
  const action = async (name, value) => {
    await page.evaluate(
      ([name, value]) => {
        if (name === 'update') window.update(value);
        else if (name === 'go') window.list.pager.go(value);
        else if (name === 'retryPage') window.list.pager.retry();
        else window.list[name](value);
      },
      [name, value],
    );
  };
  const settle = async () => {
    await page.waitForFunction(
      () =>
        window.snapshot && !window.snapshot.busy && (!window.snapshot.loading || window.snapshot.total > 0),
    );
    return read();
  };
  await settle();
  return { page, state, action, settle, read };
}

test('2.4 changed search opens page one while keeping the selected position and retrying only the page', async (t) => {
  const { state, action, settle, read } = await setup(t);
  assert.equal((await read()).page, 2);
  await action('update', { scope: 'q002', filterRevision: 1, keyword: '002' });
  const changed = await settle();
  assert.equal(changed.page, 1);
  assert.equal(changed.position, 12);
  assert.deepEqual(changed.matches, first);
  state.fail = true;
  await action('go', 2);
  const failed = await settle();
  assert.ok(failed.retryPage && !failed.retryMove);
  assert.deepEqual(failed.matches, first);
  state.fail = false;
  await action('retryPage');
  assert.equal((await settle()).page, 2);
  await action('update', { scope: 'watch', filterRevision: 2, local: stocks });
  const local = await settle();
  assert.equal(local.page, 1);
  assert.equal(local.position, 12);
  assert.ok(!local.retryPage && !local.retryMove);
  await action('next');
  assert.equal((await settle()).page, 2);
  await action('go', 3);
  assert.equal((await settle()).page, 3);
  await action('update', { local: stocks.slice(0, 18) });
  assert.equal((await settle()).page, 2);
});

test('4.3 exchange + keyword, mixed order, cross-page neighbors, resize and shrink', async (t) => {
  const { action, state, settle } = await setup(t, {}, all);
  state.calls.length = 0;
  await action('update', deep);
  let current = await settle();
  assert.equal(current.total, 20);
  assert.equal(current.position, 12);
  assert.deepEqual(current.matches, first);
  await action('next');
  current = await settle();
  assert.equal(current.code, '002013');
  assert.equal(current.page, 2);
  await action('go', 1);
  assert.equal((await settle()).position, 13);
  await action('choose', '002009');
  assert.equal((await settle()).position, 9);
  await action('next');
  assert.equal((await settle()).code, '002010');
  await action('previous');
  assert.equal((await settle()).code, '002009');
  await action('go', 3);
  assert.deepEqual((await settle()).matches, ['002019', '002020']);
  await action('choose', '002020');
  assert.equal((await settle()).next, false);
  await action('update', { size: 7 });
  assert.ok((await settle()).matches.includes('002019'));
  state.items = all.slice(0, 11);
  await action('go', 2);
  current = await settle();
  assert.equal(current.total, 9);
  assert.equal(current.page, 2);
  assert.ok(current.missing && !current.next && !current.previous);
  assert.ok(state.calls.every((q) => q.exchange === 'SZSE' && q.keyword === '002'));
});

test('4.3 do not combine incompatible position/page reads', async (t) => {
  const { action, state, settle } = await setup(t);
  state.intercept = (r, q) => {
    if (q.page === '1') r.total++;
  };
  await action('update', deep);
  let current = await settle();
  assert.ok(current.failed && !current.next && !current.previous);
  assert.deepEqual(current.matches, []);
  state.intercept = (r, q) => {
    if (q.page === '1') r.items[0] = stocks[11];
  };
  await action('retry');
  assert.equal((await settle()).failed, true);
  state.intercept = undefined;
  await action('retry');
  current = await settle();
  assert.equal(current.position, 12);
  assert.deepEqual(current.matches, first);
});

test('4.4 distinguish empty, missing and failed results, including obsolete retries', async (t) => {
  const { action, page, state, settle } = await setup(t, {}, all);
  await action('update', { scope: 'BSE', filterRevision: 1, exchange: 'BSE' });
  const empty = await settle();
  assert.ok(!empty.missing && !empty.loading && !empty.failed && !empty.total);
  await action('update', { scope: 'watch', filterRevision: 2, local: [] });
  assert.equal((await settle()).missing, false);
  await action('update', { scope: 'SSE', filterRevision: 3, local: undefined, exchange: 'SSE' });
  const missing = await settle();
  assert.ok(missing.missing && !missing.next && !missing.previous && missing.total === 2);
  state.legacy = true;
  await action('update', { ...deep, filterRevision: 4 });
  assert.equal((await settle()).failed, true);
  await page.evaluate(() => {
    window.obsoleteRetry = window.list.retry;
  });
  state.legacy = false;
  await action('update', { scope: 'SSE', filterRevision: 5, exchange: 'SSE', keyword: '' });
  await settle();
  const count = state.calls.length;
  await page.evaluate(() => window.obsoleteRetry());
  assert.equal((await settle()).total, 2);
  assert.equal(state.calls.length, count);
});

test('4.3 in-flight movement across a resize locates the new target once, even before opening the drawer', async (t) => {
  const { action, page, state, settle } = await setup(
    t,
    { ...deep, filterRevision: 0, size: 0, code: '002009' },
    all,
  );
  const held = Promise.withResolvers();
  const started = Promise.withResolvers();
  state.intercept = async (_, q) => {
    if (q.step === '1') {
      started.resolve();
      await held.promise;
    }
  };
  await action('next');
  await started.promise;
  await action('update', { size: 9 });
  await page.waitForFunction(() => window.snapshot.pages === 3);
  held.resolve();
  const target = await settle();
  assert.equal(target.code, '002010');
  assert.equal(target.page, 2);
  assert.deepEqual(
    state.calls.map((q) => [q.anchor_code, q.step, q.page_size]),
    [
      ['002009', '0', '1'],
      ['002009', '1', '1'],
      ['002010', '0', '9'],
    ],
  );
  assert.ok(state.calls.every((q) => q.exchange === 'SZSE' && q.keyword === '002'));
});

test('4.4 late SSE selection cannot replace a second SSE visit after switching to SZSE', async (t) => {
  const { action, page, state, read, settle } = await setup(
    t,
    { scope: 'SSE', code: sh.stock_code, exchange: 'SSE' },
    all,
  );
  // Let the actual old response reach the hook even after the attempt has been cancelled.
  await page.evaluate(async () => {
    const { marketApi } = await import('/src/api/market.ts');
    const locate = marketApi.locateSecurity;
    marketApi.locateSecurity = (params) => locate(params);
  });
  const held = Promise.withResolvers();
  const started = Promise.withResolvers();
  state.intercept = async (_, q) => {
    if (q.step === '1') {
      started.resolve();
      await held.promise;
    }
  };
  await action('next');
  await started.promise;
  await action('update', deep);
  assert.equal((await settle()).total, 20);
  state.items = [sh];
  await action('update', { scope: 'SSE', exchange: 'SSE', filterRevision: 2, keyword: '' });
  const changed = await settle();
  assert.equal(changed.total, 1);
  const delivered = page.waitForResponse((r) => new URL(r.url()).searchParams.get('step') === '1');
  held.resolve();
  await (await delivered).finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.deepEqual(await read(), changed);
});

test('4.4 failed manual pagination retains its page and a later exchange invalidates the retry', async (t) => {
  const { action, page, state, settle } = await setup(t, { ...deep, filterRevision: 0 }, all);
  state.fail = true;
  await action('go', 3);
  const failed = await settle();
  assert.ok(failed.retryPage && !failed.retryMove && !failed.next);
  assert.equal(failed.page, 2);
  assert.equal(failed.code, '002012');
  await page.evaluate(() => {
    window.oldPage = window.list.pager.retry;
  });
  state.fail = false;
  await action('update', { scope: 'SSE', exchange: 'SSE', filterRevision: 1, keyword: '' });
  const changed = await settle();
  assert.equal(changed.page, 1);
  assert.equal(changed.total, 2);
  const count = state.calls.length;
  await page.evaluate(() => window.oldPage());
  assert.deepEqual(await settle(), changed);
  assert.equal(state.calls.length, count);
});

test('4.4 retry an empty exchange via go(1) without replacing the current stock', async (t) => {
  const { action, state, settle, page } = await setup(t, { scope: 'BSE', exchange: 'BSE' }, all);
  const empty = await settle();
  assert.equal(empty.pages, 0);
  assert.equal(empty.total, 0);
  state.fail = true;
  await action('go', 1);
  const failed = await settle();
  assert.ok(failed.failed && !failed.retryMove);
  assert.equal(failed.code, '002012');
  state.fail = false;
  state.items = [{ ...sh, exchange: 'BSE', stock_code: '920001' }];
  await page.evaluate(() => window.list.securities.refetch());
  const recovered = await settle();
  assert.equal(recovered.code, '002012');
  assert.ok(recovered.missing && !recovered.failed && !recovered.next && !recovered.previous);
  assert.deepEqual(recovered.matches, ['920001']);
  assert.ok(state.calls.every((q) => q.exchange === 'BSE' && !q.keyword));
  assert.deepEqual(
    state.calls.map((q) => q.page || q.step),
    ['0', '1', '1', '0'],
  );
});
