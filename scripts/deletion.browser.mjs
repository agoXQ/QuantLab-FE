import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

const more = (p, title) =>
  p.locator('article.entry').filter({ hasText: title }).getByRole('button', { name: '更多' });
const confirm = (p) => p.getByRole('dialog').getByRole('button', { name: /删\s*除/ });
const menu = (p) => p.getByRole('menuitem', { name: /删除/ });
const reply = (r, data) => r.fulfill({ json: { code: 0, data } });
check('2.1', async ({ p, see }) => {
  let assets = [
    { kind: 'strategy', name: '趋势策略', id: 7, published: true },
    { kind: 'portfolio', id: 7, name: '稳健组合' },
  ];
  const writes = [];
  await p.route('**/research/assets?**', (r) =>
    reply(r, { items: assets, total: assets.length, warnings: [] }),
  );
  await p.route(/\/(strategies|portfolios)\/7$/, (r) => {
    const path = new URL(r.request().url()).pathname;
    writes.push(r.request().method() + ' ' + path);
    assets = assets.filter((a) => a.kind !== (path.includes('portfolios') ? 'portfolio' : 'strategy'));
    return r.fulfill({ status: 204 });
  });
  await p.goto('/strategies?tab=mine');
  await see('趋势策略');
  await more(p, '趋势策略').click();
  await menu(p).click();
  await see(/下架/);
  // Wait for the menu to yield keyboard control to the confirmation dialog.
  await menu(p).waitFor({ state: 'hidden' });
  await p.getByRole('dialog').locator(':focus').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(writes.length, 0);
  await more(p, '稳健组合').click();
  await menu(p).click();
  await see(/子策略/);
  await confirm(p).click();
  await more(p, '稳健组合').waitFor({ state: 'detached' });
  assert.deepEqual(writes, ['DELETE /api/v1/portfolios/7']);
  await see('趋势策略');
  await p.goto('/strategies?tab=square');
  await see('趋势策略');
  assert.equal(await more(p, '趋势策略').count(), 0);
});
const job = (id, status) => ({
  id,
  name: '任务' + id,
  status,
  version_id: id,
  strategy_id: 7,
  start_date: '2026-01-01',
  end_date: '2026-02-01',
});
check(
  '2.2',
  async ({ p, see }) => {
    let jobs = [
      job(1, 'RUNNING'),
      job(2, 'FAILED'),
      job(3, 'CANCELLED'),
      { ...job(4, 'COMPLETED'), replay_migration: { status: 'queued' } },
      job(5, 'UNKNOWN'),
    ];
    const writes = [];
    await p.route('**/backtests?**', (r) => reply(r, { items: jobs }));
    await p.route('**/backtests/*/hide', (r) => {
      writes.push(r.request().method());
      jobs = jobs.filter(
        (j) =>
          !r
            .request()
            .url()
            .endsWith('/' + j.id + '/hide'),
      );
      return r.fulfill({ status: 204 });
    });
    await p.goto('/strategies?tab=runs');
    await see('任务1');
    for (const id of [1, 4, 5]) {
      await more(p, '任务' + id).click();
      assert.equal(await menu(p).getAttribute('aria-disabled'), 'true');
      await p.locator('h1').first().click();
      await menu(p).waitFor({ state: 'hidden' });
    }
    for (const id of [2, 3]) {
      await more(p, '任务' + id).click();
      await menu(p).click();
      await p
        .getByRole('dialog')
        .getByText(/2026-01-01/)
        .waitFor();
      await confirm(p).click();
      await more(p, '任务' + id).waitFor({ state: 'detached' });
    }
    assert.deepEqual(writes, ['POST', 'POST']);
  },
  true,
);
check('2.3', async ({ p, see }) => {
  let removed = false,
    visible = false;
  await p.route('**/backtests?**', (r) => {
    const params = new URL(r.request().url()).searchParams;
    visible = params.get('visible_only') === '1';
    return reply(r, {
      items: params.has('cursor') ? (removed ? [] : [job(12, 'COMPLETED')]) : [job(13, 'COMPLETED')],
    });
  });
  await p.route('**/backtests/12/hide', (r) => {
    removed = true;
    return r.fulfill({ status: 204 });
  });
  await p.goto('/strategies?tab=runs&ids=12,13&cursor=20');
  await see('任务12');
  await more(p, '任务12').click();
  await menu(p).click();
  await confirm(p).click();
  await see('任务13');
  const params = new URL(p.url()).searchParams;
  assert.ok(visible);
  assert.equal(params.get('ids'), '13');
  assert.ok(!params.has('cursor'));
  await p.reload();
  await see('任务13');
});

check('2.1-conflict', async ({ p, see }) => {
  let writes = 0,
    reads = 0;
  await p.route('**/research/assets?**', (r) => {
    reads++;
    return reply(r, { items: [{ id: 8, kind: 'strategy', name: '关联策略' }], total: 1 });
  });
  await p.route('**/strategies/8', (r) => {
    writes++;
    return r.fulfill({ status: 409, json: { code: 20037, message: '请先解除组合引用' } });
  });
  await p.goto('/strategies?tab=mine&q=关联');
  await more(p, '关联策略').click();
  await menu(p).click();
  await confirm(p).click();
  await see(/请先解除组合引用/);
  await see('关联策略');
  assert.equal(writes, 1);
  assert.ok(reads >= 2);
  assert.equal(new URL(p.url()).searchParams.get('q'), '关联');
});
check('2.2-timeout', async ({ p, see }) => {
  let writes = 0,
    reads = 0;
  await p.route('**/backtests?**', (r) => {
    reads++;
    return reply(r, { items: [job(19, 'FAILED')] });
  });
  await p.route('**/backtests/19/hide', (r) => {
    writes++;
    return r.abort('timedout');
  });
  await p.goto('/strategies?tab=runs');
  await more(p, '任务19').click();
  await menu(p).click();
  await confirm(p).click();
  await see(/删除结果待确认/);
  await see('任务19');
  assert.equal(writes, 1);
  assert.ok(reads >= 2);
});
