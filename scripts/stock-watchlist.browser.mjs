import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Render the real watchlist hook, quote header, request interceptors and auth store
// together. Network timing and storage failures are controlled at the boundaries.
const stock = { stock_code: '600693', stock_name: '东百集团', exchange: 'SSE', industry: '' };
const server = await createServer({ server: { port: 5483, host: '127.0.0.1' } });
await server.listen();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
});
const html = await server.transformIndexHtml(
  '/watch-tests.html',
  `
  <div id="root"></div>
  <script type="module">
    import { createElement as h } from 'react';
    import { createRoot } from 'react-dom/client';
    import { App } from 'antd';
    import { MemoryRouter } from 'react-router-dom';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { useTokenStore } from '/src/store/auth.ts';
    import { useWatchlist } from '/src/store/watchlist.ts';
    import Header from '/src/components/StockQuoteHeader.tsx';

    const item = ${JSON.stringify(stock)};
    const root = createRoot(document.getElementById('root'));
    const client = new QueryClient();
    window.login = (id, access_token = 'token-' + id) =>
      useTokenStore.getState().login({ user_id: id, access_token, refresh_token: 'refresh-' + id });

    function Example({ fresh }) {
      const watchlist = useWatchlist(undefined, { fresh });
      return h('main', null,
        h(Header, { code: item.stock_code, stock: item, watchlist }),
        h('button', { id: 'row', onClick: () => watchlist.toggle(item) }, '行星标'),
        h('output', null, watchlist.items.map(i => i.stock_code).join(','))
      );
    }

    window.mount = (fresh = false) => root.render(
      h(QueryClientProvider, { client }, h(MemoryRouter, null, h(App, null, h(Example, { key: fresh, fresh }))))
    );
  </script>`,
);

async function setup(t, account = 1) {
  const p = await browser.newPage({ baseURL: server.resolvedUrls.local[0] });
  t.after(() => p.close());
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  p.setDefaultTimeout(5000);
  const state = { items: [], reads: [], writes: [], refreshes: [] };
  await p.route('**/watch-tests.html', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await p.route('**/api/v1/**', async (r) => {
    const req = r.request();
    const auth = req.headers().authorization;
    const { pathname } = new URL(req.url());
    const send = (data) => r.fulfill({ json: { code: 0, data } });
    const fail = (status) => r.fulfill({ status, json: { code: status, message: 'fixture' } });
    if (pathname.endsWith('/users/token/refresh')) {
      state.refreshes.push(req.postDataJSON().refresh_token);
      if (state.refresh) await state.refresh;
      return send({ user_id: 1, access_token: 'renewed', refresh_token: 'next' });
    }
    if (req.method() === 'GET') {
      state.reads.push(auth);
      if (state.failRead) return fail(500);
      return send({ items: state.items });
    }
    state.writes.push({ auth, method: req.method() });
    if (state.delay) await state.delay;
    if (state.unauthorized && auth === 'Bearer token-1') return fail(401);
    if (state.reject) return fail(403);
    state.items = req.method() === 'DELETE' ? [] : [stock];
    if (state.loseReply) {
      state.failRead = true;
      return r.abort();
    }
    return send({ added: 1, unchanged: 0 });
  });
  await p.goto('/watch-tests.html', { timeout: 30000 });
  await p.waitForFunction(() => window.mount !== undefined);
  await p.evaluate((id) => {
    if (id) window.login(id);
    window.mount();
  }, account);
  const star = p.locator('.quote-star');
  await p.locator('.quote-star[aria-pressed=false]:enabled').waitFor();
  if (account) await p.waitForFunction(() => !document.querySelector('.quote-star').disabled);
  return { p, state, star };
}

test('1.2 re-entering the watchlist does a fresh read even with warm account data', async (t) => {
  const { p, state } = await setup(t);
  assert.equal(state.reads.length, 1);
  state.items = [stock];
  await p.evaluate(() => window.mount(true));
  await p.waitForLoadState('networkidle');
  assert.equal(state.reads.length, 2);
  await p.waitForFunction(() => document.querySelector('output')?.innerText === '600693');
});

test('1.2 unreadable membership is retried before an account can write', async (t) => {
  const { p, star, state } = await setup(t);
  state.items = [{}];
  await p.evaluate(() => window.login(2));
  await p.waitForLoadState('networkidle');
  assert.equal(await star.getAttribute('aria-pressed'), null);
  assert.equal(await star.getAttribute('aria-label'), '重试加载自选');
  state.items = [stock];
  await star.click();
  await p.locator('.quote-star[aria-pressed=true]').waitFor();
  assert.equal(state.writes.length, 0);
});

test('2.1 failed local persistence restores guest membership and permits retry', async (t) => {
  const { p, star } = await setup(t, null);
  await p.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'quantlab-watchlists') {
        Storage.prototype.setItem = save;
        throw new Error('storage full');
      }
      save.call(this, key, value);
    };
  });
  await star.click();
  await p.locator('.ant-message-error').waitFor();
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  assert.equal(await p.locator('output').innerText(), '');
  await star.click();
  await p.locator('.quote-star[aria-pressed=true]').waitFor();
  assert.equal(await p.locator('output').innerText(), '600693');
});

test('2.1 row and header cannot both submit the same operation', async (t) => {
  const { p, star, state } = await setup(t);
  const gate = Promise.withResolvers();
  state.delay = gate.promise;
  const sent = p.waitForRequest('**/watchlist/items');
  await p.evaluate(() => {
    document.querySelector('#row').click();
    document.querySelector('.quote-star').click();
  });
  await sent;
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  gate.resolve();
  await p.locator('.quote-star[aria-pressed=true]').waitFor();
  assert.equal(state.writes.length, 1);
  assert.equal(state.reads.length, 2);
  await star.click();
  await p.locator('.quote-star[aria-pressed=false]').waitFor();
  assert.deepEqual(
    state.writes.map((w) => w.method),
    ['POST', 'DELETE'],
  );
});

test('2.1 rejected add retries its target, lost reply does not invert or duplicate the write', async (t) => {
  const { p, star, state } = await setup(t);
  state.reject = true;
  await star.click();
  await p.locator('.ant-message-error').waitFor();
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  state.reject = false;
  state.loseReply = true;
  await star.click();
  await p.locator('.quote-star[aria-label^="重试"]:enabled').waitFor();
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  assert.equal(state.items.length, 1);
  state.failRead = false;
  await star.click();
  await p.locator('.quote-star[aria-pressed=true]').waitFor();
  assert.equal(state.writes.length, 2);
});

test('2.1 retrying a delete whose confirmation failed keeps the original removal goal', async (t) => {
  const { p, star, state } = await setup(t);
  await star.click();
  await p.locator('.quote-star[aria-pressed=true]:enabled').waitFor();
  state.failRead = true;
  await star.click();
  await p.locator('.quote-star[aria-label="重试移出自选"]:enabled').waitFor();
  assert.equal(await star.getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('output').innerText(), '600693');
  state.failRead = false;
  await star.click();
  await p.locator('.quote-star[aria-pressed=false]').waitFor();
  assert.deepEqual(
    state.writes.map((w) => w.method),
    ['POST', 'DELETE'],
  );
});

test('2.1 a switched account must reread an interrupted write when it returns', async (t) => {
  const { p, star, state } = await setup(t);
  const gate = Promise.withResolvers();
  state.delay = gate.promise;
  const first = p.waitForRequest('**/watchlist/items');
  await star.click();
  await first;
  const switched = p.waitForResponse('**/watchlist?*');
  await p.evaluate(() => window.login(2));
  await switched;
  gate.resolve();
  await p.locator('.quote-star[aria-pressed=false]:enabled').waitFor();
  assert.equal(await p.locator('output').innerText(), '');
  await p.evaluate(() => window.login(1));
  await p.waitForLoadState('networkidle');
  assert.deepEqual(state.reads, ['Bearer token-1', 'Bearer token-2', 'Bearer token-1']);
  assert.equal(await star.getAttribute('aria-pressed'), 'true');
});

test('2.1 pre-dispatch renewal cannot send the previous account’s add as a new user', async (t) => {
  const { p, star, state } = await setup(t);
  const gate = Promise.withResolvers();
  state.refresh = gate.promise;
  const renewing = p.waitForRequest('**/users/token/refresh');
  await p.evaluate(() => window.login(1, 'x.' + btoa(JSON.stringify({ exp: 1 })) + '.x'));
  await star.click();
  await renewing;
  const read = p.waitForResponse('**/watchlist?*');
  await p.evaluate(() => window.login(2));
  await read;
  const done = p.waitForResponse('**/users/token/refresh');
  gate.resolve();
  await done;
  await p.waitForLoadState('networkidle');
  assert.deepEqual(state.writes, []);
  assert.equal(state.reads.at(-1), 'Bearer token-2');
});

test('2.1 switching accounts while a 401 refresh is pending drops the old retry', async (t) => {
  const { p, star, state } = await setup(t);
  const gate = Promise.withResolvers();
  state.unauthorized = true;
  state.refresh = gate.promise;
  const renewing = p.waitForRequest('**/users/token/refresh');
  await star.click();
  await renewing;
  const read = p.waitForResponse('**/watchlist?*');
  await p.evaluate(() => window.login(2));
  await read;
  const done = p.waitForResponse('**/users/token/refresh');
  gate.resolve();
  await done;
  await p.waitForLoadState('networkidle');
  assert.deepEqual(state.writes, [{ auth: 'Bearer token-1', method: 'POST' }]);
  assert.deepEqual(state.reads, ['Bearer token-1', 'Bearer token-2']);
});

test('2.1 delayed unauthorized response must not renew a different account', async (t) => {
  const { p, star, state } = await setup(t);
  const gate = Promise.withResolvers();
  state.unauthorized = true;
  state.delay = gate.promise;
  const first = p.waitForRequest('**/watchlist/items');
  await star.click();
  await first;
  const read = p.waitForResponse('**/watchlist?*');
  await p.evaluate(() => window.login(2));
  await read;
  gate.resolve();
  await p.waitForLoadState('networkidle');
  assert.deepEqual(state.refreshes, []);
  assert.deepEqual(state.writes, [{ auth: 'Bearer token-1', method: 'POST' }]);
});

test('2.1 same account 401 still refreshes and retries once', async (t) => {
  const { p, star, state } = await setup(t);
  state.unauthorized = true;
  await star.click();
  await p.locator('.quote-star[aria-pressed=true]').waitFor();
  assert.deepEqual(
    state.writes.map((w) => w.auth),
    ['Bearer token-1', 'Bearer renewed'],
  );
  assert.deepEqual(state.refreshes, ['refresh-1']);
});
