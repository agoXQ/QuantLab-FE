import assert from 'node:assert/strict';
import { check, tdx } from './research-fixture.browser.mjs';

const legacy = 'quantlab-formulas',
  key = 'ql-formula-drafts-71';
const formula = (id, name, expression, extra = {}) => ({
  id,
  name,
  expression,
  rule_type: 'stock_select',
  formula_profile: tdx,
  visibility: 1,
  description: '',
  created_at: 100,
  updated_at: 200,
  ...extra,
});
const L = formula('f-1', '突破', 'C>10'),
  T = formula('temp-2', '草稿', 'C>11');
const cloud = Array.from({ length: 5 }, (_, i) =>
  formula(i + 1, i ? '云端' + i : '突破', 'C>' + (20 + i), { owner_id: 71, visibility: i === 1 ? 2 : 1 }),
);
const envelope = (rows) => JSON.stringify({ state: { formulas: rows, keep: 1 }, version: 0, other: 'keep' });
const row = (p, expr) => p.locator('article.entry').filter({ has: p.getByText(expr, { exact: true }) });
const local = (p) => p.getByRole('button', { name: '本地', exact: true });
const read = (p, k) => p.evaluate((k) => localStorage.getItem(k), k);
const write = (p, k, v) => p.evaluate(([k, v]) => localStorage.setItem(k, v), [k, v]);
async function setup(p, rows = cloud, initial = envelope([L])) {
  const api = { posts: [], deletes: [], status: 200, rows, fail: false };
  await p.addInitScript(
    ([k, v, d, t]) => {
      if (!localStorage.getItem('fixtureInit')) {
        localStorage.setItem('fixtureInit', 'yes');
        localStorage.setItem(k, v);
        localStorage.setItem(d, t);
      }
    },
    [legacy, initial, key, JSON.stringify([T])],
  );
  await p.route('**/api/v1/formulas/library**', async (r) => {
    const req = r.request(),
      q = new URL(req.url()).searchParams;
    const ok = (data) => r.fulfill({ json: { code: 0, data } });
    if (req.method() === 'DELETE') {
      api.deletes.push(req.url());
      api.rows = api.rows.filter((f) => !req.url().endsWith('/' + f.id));
      return ok({});
    }
    if (req.method() === 'POST') {
      api.posts.push(req.postDataJSON());
      if (api.fail) return r.fulfill({ status: 503, json: { code: 503, message: 'offline' } });
      const added = { ...req.postDataJSON(), id: 99, owner_id: 71, visibility: 1 };
      api.rows = [added, ...api.rows];
      return ok({ formula: added });
    }
    if (api.status !== 200)
      return r.fulfill({ status: api.status, json: { code: api.status, message: 'unavailable' } });
    const start = Number(q.get('offset'));
    const items = api.rows.filter((x) => q.get('scope') === 'mine' && x.name.includes(q.get('q') || ''));
    return ok({ items: items.slice(start, start + Number(q.get('limit'))), total: items.length });
  });
  return api;
}
async function open(p) {
  await p.goto('/formulas');
  await p.locator('article.entry').first().waitFor();
}
check('1.1', async ({ p }) => {
  const original = envelope([L, { ...L, id: 'seed-price-volume', name: '价量趋势选股', expression: 'C>88' }]);
  await setup(p, [], original);
  await open(p);
  await p.reload();
  await p.locator('article.entry').first().waitFor();
  assert.equal(await read(p, legacy), original);
  assert.equal(await read(p, key), JSON.stringify([T]));
  assert.equal(await p.locator('article.entry').count(), 3, 'old formula and edited example must survive');
});
check('1.2', async ({ p }) => {
  const api = await setup(p, [], 'broken');
  await open(p);
  assert.match(await p.locator('.hub').innerText(), /本机共享.*读取失败/);
  assert.equal(await read(p, legacy), 'broken');
  await write(p, legacy, envelope([L]));
  await p.getByRole('button', { name: '重试读取本机共享' }).click();
  await row(p, L.expression).waitFor();
  const auth = JSON.parse(await read(p, 'quantlab-auth'));
  auth.state.userId = 72;
  await write(p, 'quantlab-auth', JSON.stringify(auth));
  api.rows = [];
  await p.reload();
  await row(p, L.expression).waitFor();
  assert.equal(await row(p, T.expression).count(), 0);
  assert.equal(await read(p, key), JSON.stringify([T]));
  auth.state.userId = 71;
  await write(p, 'quantlab-auth', JSON.stringify(auth));
  await p.reload();
  await row(p, T.expression).waitFor();
  await row(p, L.expression).waitFor();
});
check(
  '2.1',
  async ({ p, btn }) => {
    await setup(p);
    await open(p);
    await p.getByText('7 个公式', { exact: true }).waitFor();
    await btn('下一页').first().click();
    await row(p, 'C>10').waitFor();
    assert.equal(await p.locator('article.entry').count(), 2);
    await local(p).click();
    await p.getByPlaceholder('搜索公式名称、表达式').fill('C>10');
    await row(p, 'C>11').waitFor({ state: 'hidden' });
    await row(p, 'C>10').waitFor();
    await btn('公式广场').click();
    await row(p, 'C>10').waitFor({ state: 'hidden' });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  },
  true,
);
check('2.2', async ({ p, btn }) => {
  const api = await setup(p);
  api.status = 503;
  await open(p);
  await p.getByText('公式加载失败', { exact: false }).first().waitFor();
  assert.equal(await row(p, L.expression).count(), 1, 'local results must survive a service failure');
  api.status = 200;
  await p
    .getByRole('button', { name: /重\s*试/ })
    .first()
    .click();
  await row(p, 'C>20').waitFor();
  await p.getByPlaceholder('搜索公式名称、表达式').fill('不存在');
  await p.getByText('没有匹配的公式').waitFor();
  await btn('清空筛选').click();
  await row(p, 'C>20').waitFor();
});
check('2.3', async ({ p, btn }) => {
  await setup(p, cloud, envelope([L, { ...L, id: 'b', name: '不合适', rule_type: 'buy_rule' }]));
  const requests = [];
  await p.route('**/api/v1/trainings', (r) => {
    requests.push(r.request().postDataJSON());
    return r.fulfill({ json: { code: 0, data: { batch_id: 'a', opportunities: [] } } });
  });
  await p.goto('/trainings');
  await btn('自定义设置').click();
  const select = p
    .locator('.training-setup .ant-form-item')
    .filter({ hasText: /选择.*选股公式/ })
    .locator('.ant-select');
  await select.click();
  const menu = p.locator('.ant-select-dropdown:visible');
  await menu.waitFor();
  assert.match(await menu.innerText(), /本机共享/);
  assert.doesNotMatch(await menu.innerText(), /不合适/);
  for (const expr of ['C>10', 'C>11', 'C>20', 'C>21']) {
    if (!(await menu.isVisible())) await select.click();
    await select.locator('input').fill(expr);
    await menu.locator('.ant-select-item-option').filter({ hasText: expr }).first().click();
    await menu.waitFor({ state: 'hidden' });
    const response = p.waitForResponse(
      (r) => r.url().endsWith('/trainings') && r.request().method() === 'POST',
    );
    await p.getByText('查找可练习的行情', { exact: true }).click();
    await response;
    assert.equal(requests.at(-1).formula_text, expr);
    assert.equal(requests.at(-1).formula_id, undefined);
  }
  await select.hover();
  await select.locator('.ant-select-clear').click();
  await p.getByText('查找可练习的行情', { exact: true }).click();
  await p.waitForFunction(() => !document.querySelector('.ant-btn-loading'));
  assert.equal(requests.length, 5);
  assert.equal(requests.at(-1).formula_text, undefined);
});
check('2.4', async ({ p }) => {
  await setup(p);
  for (const [url, placeholder] of [
    ['/formulas/screener', '从公式库加载选股公式'],
    ['/formulas/sandbox', '选择已保存的公式…'],
  ]) {
    await p.goto(url);
    await p.locator('.ant-select').filter({ hasText: placeholder }).first().click();
    // Await the open animation before the virtual list measures or scrolls its options.
    const menu = p.locator('.ant-select-dropdown:visible:not(.ant-slide-up)');
    await menu.waitFor();
    assert.match(await menu.innerText(), /本机共享/);
    await menu.getByText('突破 · 本机共享 · 选股规则 · C>10', { exact: true }).click();
    await p.locator('.cm-content').filter({ hasText: 'C>10' }).first().waitFor();
  }
  await p.goto('/strategies/new?blank=new');
  await p.locator('.wb-preview').filter({ hasText: '本机暂存' }).first().waitFor();
  await p.locator('.wb-preview').filter({ hasText: '本机共享' }).first().waitFor();
});
async function target(p) {
  await open(p);
  assert.equal(await row(p, L.expression).count(), 1, 'shared formula must be manageable');
  await row(p, L.expression).getByLabel('删除公式').click();
  await p.getByText(/同一浏览器的其他账号/).waitFor();
}
check('3.1', async ({ p }) => {
  const api = await setup(p, []);
  await target(p);
  const panel = p.locator('.ant-popover:visible');
  await panel.locator('button').first().click();
  assert.equal(await read(p, legacy), envelope([L]));
  await target(p);
  const [other] = await Promise.all([
    p.waitForEvent('popup'),
    p.evaluate(() => {
      window.open('about:blank');
    }),
  ]);
  const changed = envelope([{ ...L, expression: 'C>33' }]);
  await write(other, legacy, changed);
  await row(p, 'C>33').waitFor();
  await panel.locator('button').last().click();
  await p
    .getByText(/已变化/)
    .first()
    .waitFor();
  assert.equal(await read(p, legacy), changed);
  assert.deepEqual(api.deletes, []);
});
check(
  '3.2',
  async ({ p }) => {
    const api = await setup(p, cloud.slice(0, 1));
    await target(p);
    await p.locator('.ant-popover:visible button').last().click();
    await row(p, L.expression).waitFor({ state: 'hidden' });
    await p.reload();
    await row(p, T.expression).waitFor();
    assert.equal(await read(p, legacy), envelope([]));
    await row(p, T.expression).getByLabel('删除公式').click();
    await p.locator('.ant-popover:visible button').last().click();
    await row(p, T.expression).waitFor({ state: 'hidden' });
    assert.equal(await read(p, key), '[]');
    assert.deepEqual(api.deletes, []);
    await row(p, 'C>20').waitFor();
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  },
  true,
);
check('3.3', async ({ p }) => {
  const api = await setup(p, cloud.slice(0, 1));
  await open(p);
  const copy = row(p, L.expression).getByText('另存到我的云端');
  assert.equal(await copy.count(), 1);
  await copy.click();
  assert.deepEqual(api.posts, []);
  await p.locator('.ant-modal:visible .ant-modal-footer .ant-btn-primary').click();
  await p.locator('.ant-modal:visible').waitFor({ state: 'hidden' });
  assert.equal(api.posts.length, 1);
  assert.equal(api.posts[0].expression, L.expression);
  assert.equal(api.posts[0].id, undefined);
  assert.equal(await read(p, legacy), envelope([L]));
  await row(p, 'C>20').waitFor();
});
check('3.4', async ({ p }) => {
  const api = await setup(p, []);
  api.fail = true;
  await p.goto('/formulas/screener');
  await p.getByText('保存公式', { exact: true }).click();
  await p.getByPlaceholder('例如：价量趋势').fill('断网样本');
  await p.locator('.ant-modal:visible .ant-modal-footer .ant-btn-primary').click();
  await p.locator('.ant-modal:visible').waitFor({ state: 'hidden' });
  assert.equal(await read(p, legacy), envelope([L]), 'offline saves must not rewrite legacy state');
  assert.equal(JSON.parse(await read(p, key)).length, 2);
  api.fail = false;
  await open(p);
  await p
    .locator('article.entry')
    .filter({ hasText: '断网样本' })
    .getByText(/编.*辑/)
    .click();
  await p.locator('.ant-modal:visible .ant-modal-footer .ant-btn-primary').click();
  await p.locator('.ant-modal:visible').waitFor({ state: 'hidden' });
  assert.equal(await read(p, key), JSON.stringify([T]));
  assert.equal(await read(p, legacy), envelope([L]));
});

check('2.2 empty and denied', async ({ p }) => {
  const api = await setup(p, [], envelope([]));
  await open(p);
  await write(p, key, '[]');
  await p.reload();
  await p.getByText('还没有公式', { exact: true }).waitFor();
  api.status = 403;
  await p.reload();
  await p.getByText(/无权读取云端公式/).waitFor();
  assert.equal(await p.getByText('还没有公式', { exact: true }).count(), 0);
  await local(p).click();
  await p.getByText('还没有本地公式', { exact: true }).waitFor();
});
check('2.3 stale selection and locked version', async ({ p, btn, calls }) => {
  await setup(p, []);
  await p.goto('/trainings');
  await btn('自定义设置').click();
  const input = p.getByRole('combobox', { name: '选择选股公式' });
  await input.click();
  await p
    .locator('.ant-select-dropdown:visible:not(.ant-slide-up)')
    .getByText('突破 · 本机共享 · 选股规则 · C>10', { exact: true })
    .click();
  await write(p, legacy, envelope([]));
  await p.getByText('查找可练习的行情', { exact: true }).click();
  await p.getByText(/公式已变化/).waitFor();
  assert.equal(calls.filter((r) => r.method === 'POST' && r.path === '/trainings').length, 0);
  await p.goto('/trainings?strategy_id=7&version_id=12');
  await input.waitFor();
  assert(await input.isDisabled());
});
check('3.4 workshop failure and local write rejection', async ({ p }) => {
  const api = await setup(p, []);
  api.fail = true;
  await open(p);
  await p.getByText('新建公式', { exact: true }).first().click();
  const modal = p.locator('.ant-modal:visible');
  await modal.locator('input').first().fill('工坊离线');
  await modal.locator('.cm-content').first().fill('C>9');
  const save = modal.locator('.ant-modal-footer .ant-btn-primary');
  await p.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('ql-formula-drafts')) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, k, v);
    };
    window.restoreStorage = () => (Storage.prototype.setItem = original);
  });
  await save.click();
  await p.getByText(/本地公式写入失败/).waitFor();
  assert.equal(await read(p, key), JSON.stringify([T]));
  assert.equal(await modal.locator('input').first().inputValue(), '工坊离线');
  await p.evaluate(() => window.restoreStorage());
  await save.click();
  await modal.waitFor({ state: 'hidden' });
  await row(p, 'C>9').waitFor();
  assert.equal(JSON.parse(await read(p, key)).length, 2);
  assert.equal(await read(p, legacy), envelope([L]));
});

check('3.2 deleting last local item returns to the cloud page', async ({ p, btn }) => {
  const api = await setup(p);
  await open(p);
  await p.getByText('7 个公式', { exact: true }).waitFor();
  await btn('下一页').first().click();
  for (const f of [T, L]) {
    await row(p, f.expression).getByLabel('删除公式').click();
    await p.locator('.ant-popconfirm:visible .ant-btn-primary').click();
    await row(p, f.expression).waitFor({ state: 'hidden' });
  }
  await row(p, 'C>20').waitFor();
  assert.deepEqual(api.deletes, []);
  assert.equal(await p.locator('article.entry').count(), 5);
  await row(p, 'C>20').getByLabel('删除公式').click();
  await p.locator('.ant-popconfirm:visible .ant-btn-primary').click();
  await p.getByText('4 个公式', { exact: true }).waitFor();
  assert.equal(api.deletes.length, 1);
  assert(api.deletes[0].endsWith('/formulas/library/1'));
  assert.equal(await read(p, legacy), envelope([]));
});
check('2.3 training search includes later server pages', async ({ p, btn }) => {
  await setup(
    p,
    Array.from({ length: 201 }, (_, i) => formula(i + 1, '选股样本' + i, 'C>' + i)),
  );
  await p.goto('/trainings');
  await btn('自定义设置').click();
  const input = p.getByRole('combobox', { name: '选择选股公式' });
  await input.click();
  await input.fill('选股样本200');
  await p.locator('.ant-select-item-option').filter({ hasText: '选股样本200' }).first().waitFor();
});

check('2.2 cloud rejection keeps local results', async ({ p }) => {
  const api = await setup(p, cloud.slice(0, 1));
  await open(p);
  await row(p, 'C>20').waitFor();
  api.status = 403;
  await p.getByPlaceholder('搜索公式名称、表达式').fill('突破');
  await p.getByText(/无权读取云端公式/).waitFor();
  assert.equal(await row(p, 'C>20').count(), 0);
  assert.equal(await row(p, L.expression).count(), 1);
  assert.equal(await row(p, T.expression).count(), 0);
});
check('3.1 no Web Locks and rejected deletion', async ({ p }) => {
  await p.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  const api = await setup(p, []);
  await target(p);
  await p.evaluate((k) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, v) {
      if (name === k) throw new DOMException('blocked', 'SecurityError');
      return original.call(this, name, v);
    };
  }, legacy);
  await p.locator('.ant-popconfirm:visible .ant-btn-primary').click();
  await p.getByText(/本地公式写入失败/).waitFor();
  assert.equal(await read(p, legacy), envelope([L]));
  await target(p);
  await p.locator('.ant-popconfirm:visible .ant-btn-primary').click();
  await row(p, L.expression).waitFor({ state: 'hidden' });
  assert.equal(await read(p, legacy), envelope([]));
  assert.deepEqual(api.deletes, []);
});
check('3.4 cloud success keeps a concurrently changed draft', async ({ p }) => {
  const api = await setup(p, []);
  await open(p);
  await row(p, T.expression).getByRole('button', { name: '编辑' }).click();
  const updated = JSON.stringify([{ ...T, expression: 'C>99' }]);
  await write(p, key, updated);
  await p.locator('.ant-modal:visible .ant-modal-footer .ant-btn-primary').click();
  await p.getByText(/已保存到云端，本机暂存未清理/).waitFor();
  assert.equal(api.posts.length, 1);
  assert.equal(api.posts[0].expression, T.expression);
  assert.equal(await read(p, key), updated);
  assert.equal(await read(p, legacy), envelope([L]));
});
