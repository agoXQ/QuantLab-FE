import assert from 'node:assert/strict';
import { check as run, screen, edit, tdx } from './research-fixture.browser.mjs';
const check = (id, fn) => run(id, fn, true);
const home = '/workspace';
check('seven', async ({ p, see, count }) => {
  await p.goto('/strategies/7/edit');
  await see('策略研究工作台');
  await p.locator('#title').fill('完整草稿');
  for (let i = 0; i < 7; i++) {
    await p.locator('.wb-categories button').nth(i).tap();
    await p.locator('.cm-content').fill('C>' + i);
  }
  await p.getByRole('button', { name: '策略信息' }).tap();
  await p.locator('#change_log').fill('复验说明');
  await p.locator('#description').fill('说明甲');
  await p.waitForTimeout(1200);
  assert.equal(count('/versions'), 0);
  await p.reload();
  await p.getByText('恢复本机草稿').tap();
  await p.waitForTimeout(450);
  for (let i = 0; i < 7; i++) {
    await p.locator('.wb-categories button').nth(i).tap();
    assert.equal(await p.locator('.cm-content').textContent(), 'C>' + i);
  }
  await p.getByRole('button', { name: '策略信息' }).tap();
  assert.equal(await p.locator('#change_log').inputValue(), '复验说明');
  assert.equal(await p.locator('#description').inputValue(), '说明甲');
});
check('blankReload', async ({ p, see }) => {
  await p.goto(home);
  await p.getByText('从空白策略开始').tap();
  await p.locator('#title').fill('不应消失');
  await see(/已暂存到本机/);
  await p.reload();
  await see('策略研究工作台');
  await p.waitForTimeout(550);
  assert.ok(
    (await p.getByText('恢复本机草稿').count()) || (await p.locator('#title').inputValue()) === '不应消失',
    'reload blank entry must recover',
  );
});
check('touchControls', async ({ p, btn, see }) => {
  await p.goto(home);
  await see('热门策略');
  const link = await p.getByText('入门教程', { exact: true }).filter({ visible: true }).first().boundingBox();
  await p.goto(edit);
  await see('策略研究工作台');
  const back = await btn('返回').isVisible();
  await p.goto(screen);
  await btn('开始选股').tap();
  await see('样本0');
  const targets = await p
    .locator('.screening-results .ant-checkbox-wrapper,.research-page a[href="/markets/watchlist"]')
    .evaluateAll((nodes) => nodes.filter((n) => n.offsetWidth).map((n) => [n.offsetWidth, n.offsetHeight]));
  assert.ok(
    link.height >= 44 && back && targets.length >= 3 && targets.every(([w, h]) => w >= 44 && h >= 44),
    JSON.stringify({ link, back, targets }),
  );
});
check('lateTitle', async ({ p, btn, see }) => {
  await p.goto(edit);
  await see('策略研究工作台');
  await p.locator('#title').fill('测试');
  await p.locator('.cm-content').first().fill('C>O');
  await p.locator('#title').clear();
  await p.locator('.wb-results').scrollIntoViewIfNeeded();
  await btn('保存版本').tap();
  await p.waitForTimeout(500);
  const box = await p.locator('#title').boundingBox();
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'title');
  assert.equal(await p.locator('.cm-tooltip-autocomplete:visible').count(), 0);
  assert.ok(box.y > 50 && box.y < 620, JSON.stringify(box));
});
check('retryJobs', async ({ p, btn, see, calls }) => {
  let fail = true;
  await p.route('**/api/v1/backtests*', (r) =>
    fail ? r.fulfill({ status: 503, json: { message: '不可用' } }) : r.fallback(),
  );
  await p.goto(home);
  await see('重试我的回测');
  assert.equal(await p.getByText('从空白策略开始').count(), 0);
  assert.ok(await p.locator('.research-page a[href="/formulas/screener"]').isVisible());
  const before = calls.filter((x) => x.path === '/strategies').length;
  fail = false;
  await btn('重试我的回测').tap();
  await see('从空白策略开始');
  assert.equal(calls.filter((x) => x.path === '/strategies').length, before);
});
check('twoDrafts', async ({ p, see }) => {
  for (const title of ['草稿一', '草稿二']) {
    await p.goto(home);
    await p.getByText('新建策略', { exact: true }).tap();
    await p.locator('#title').fill(title);
    await see(/已暂存到本机/);
  }
  await p.goto(home);
  await see('草稿一');
  assert.deepEqual(await p.locator('.resume-card article strong').allTextContents(), ['草稿二', '草稿一']);
  await p.getByText('继续编辑').first().tap();
  await p.waitForFunction(() => document.querySelector('#title')?.value === '草稿二');
});
check('untouched', async ({ p, btn, see, state, count }) => {
  state.strategy = { current_version_id: 12 };
  state.versions = [{ formula_text: 'C>O', id: 12, formula_profile: tdx, strategy_id: 7 }];
  await p.goto('/strategies/7/edit');
  await see('策略研究工作台');
  await btn('策略回测').tap();
  await p.locator('#wb-start').waitFor();
  await p.keyboard.press('Escape');
  await p.waitForURL('**/7/edit');
  assert.equal(count('/versions') + count('/backtests'), 0);
});
check('publishRetry', async ({ p, btn, see, count }) => {
  let attempts = 0;
  await p.route('**/strategies/7/publish', (r) =>
    ++attempts === 1 ? r.fulfill({ status: 403, json: { message: '权限拒绝' } }) : r.fallback(),
  );
  await p.goto(edit);
  await p.locator('#title').fill('发布测试');
  await p.locator('.cm-content').first().fill('C>O');
  for (let n = 0; n < 2; n++) {
    await btn('发布策略').tap();
    await btn('确认发布').tap();
    if (!n) await see(/版本已保存，发布失败/);
  }
  await p.waitForURL('**/7/edit');
  assert.deepEqual([count('/strategies'), count('/versions'), attempts], [1, 1, 2]);
});
check('advancedError', async ({ p, btn, see, count }) => {
  await p.route('**/formulas/validate', (r) =>
    r.request().postDataJSON().formula === 'bad'
      ? r.fulfill({ json: { code: 0, data: { valid: false, formula_profile: tdx, error: '无效风险规则' } } })
      : r.fallback(),
  );
  await p.goto(edit);
  await p.locator('#title').fill('高级错误');
  await p.locator('.cm-content').first().fill('C>O');
  await btn('风险').tap();
  await btn('设置风控').tap();
  await p.getByLabel('使用个股风险公式').check();
  await p.locator('.cm-content').fill('bad');
  await see(/无效风险规则/);
  await btn('选股').tap();
  const group = p.locator('#rule-risk_rule');
  await btn('保存版本').tap();
  await p.waitForTimeout(600);
  assert.ok(await group.evaluate((d) => d.contains(document.activeElement)), 'first invalid rule focused');
  assert.equal(count('/strategies'), 0);
});
check('poolLimit', async ({ p, btn, see, calls, state }) => {
  state.items = 500;
  await p.goto(screen + '?stocks=600000&date=2026-12-10');
  await p.getByLabel('股票代码列表').fill(Array.from({ length: 550 }, (_, i) => 600000 + i).join(' '));
  await see(/本次筛选 500 只，已忽略 50 只/);
  await btn('开始选股').tap();
  await see(/已达返回上限/);
  const input = calls.find((c) => c.path === '/formulas/screen').body;
  assert.equal(input.as_of_date, '2026-12-10');
  assert.equal(input.universe_filter.stock_codes.length, 500);
  await p.locator('.screening-results .ant-checkbox-wrapper').nth(1).tap();
  await see(/加入所选 1 只/);
  await p.getByLabel('股票代码列表').fill('600001');
  await see(/条件已修改/);
  assert.equal(await p.getByText(/加入所选/).count(), 0);
  await btn('恢复上次条件').tap();
  assert.equal((await p.getByLabel('股票代码列表').inputValue()).split(' ').length, 550);
});
check('emptyRun', async ({ p, btn, see, state, count }) => {
  state.items = 0;
  await p.goto(screen);
  await see('尚未执行');
  await btn('开始选股').tap();
  await see(/本次返回 0 只/);
  assert.equal(await p.getByText(/全部加入自选/).count(), 0);
  assert.equal(count('/screen'), 1);
});
check('foreign', async ({ p, btn, see, state, count }) => {
  state.strategy = { author_id: 88 };
  await p.goto(screen + '?strategy_id=7&version_id=12');
  await p.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'C>O');
  await btn('开始选股').tap();
  await see('样本0');
  assert.equal(await btn('保存本次选股并跟踪').count(), 0);
  assert.equal(count('/signals'), 0);
});
check('reachable', async ({ p, see, btn }) => {
  for (const [url, ready] of [
    [edit, '策略研究工作台'],
    [screen, '股票池'],
  ]) {
    await p.goto(url);
    await see(ready);
    await p.setViewportSize({ width: 360, height: 450 });
    if (url === edit) {
      await p.locator('#title').tap();
    } else {
      await btn('开始选股').tap();
      await see('样本0');
      await btn('套用主力资金示例').tap();
      await p.getByRole('spinbutton').first().tap();
    }
    await p.waitForTimeout(300);
    const check = await p.evaluate(() => {
      const focus = document.activeElement.getBoundingClientRect();
      const footer = document.querySelector('.research-actions').getBoundingClientRect();
      const nav = document.querySelector('.mobile-nav').getBoundingClientRect();
      return [focus.y, focus.bottom, footer.y, footer.bottom, nav.y];
    });
    console.log(url, check);
    assert.ok(check[0] >= 50 && check[1] <= check[2] && check[3] <= check[4] + 1);
  }
});
check('keyLinks', async ({ p, see }) => {
  await p.route('**/strategies?*', (r) =>
    r.fulfill({ json: { code: 0, data: { items: [{ id: 5, title: '可浏览策略', author_id: 87 }] } } }),
  );
  await p.goto(home);
  await see('可浏览策略');
  const title = p.getByText('可浏览策略').first();
  assert.ok(
    await title.evaluate((n) => !!n.closest('a[href],button,[tabindex="0"]')),
    'keyboard access for recommendations',
  );
});
check('versionRejected', async ({ p, btn, see, count }) => {
  let versions = 0;
  await p.route('**/strategies/7/versions', (r) =>
    r.request().method() === 'POST' && ++versions === 1
      ? r.fulfill({ status: 400, json: { code: 400, message: '内容不完整' } })
      : r.fallback(),
  );
  await p.goto(edit);
  await p.locator('#title').fill('建版失败');
  await p.locator('.cm-content').first().fill('C>O');
  await btn('保存版本').tap();
  await see(/内容不完整/);
  assert.match(await p.locator('.ant-alert').first().innerText(), /已创建|已保存|已更新/);
  await btn('保存版本').tap();
  await p.waitForURL('**/7/edit');
  assert.deepEqual([count('/strategies'), versions], [1, 2]);
});
check('desktopKeys', async ({ p, btn, see }) => {
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  const detail = p.getByRole('button', { name: /查看K线.*样本0/ });
  assert.ok(await detail.count(), 'keyboard must reach stock chart');
  await detail.focus();
  await p.keyboard.press('Enter');
  await p.getByRole('dialog').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.waitForTimeout(400);
  assert.ok(await detail.evaluate((n) => document.activeElement === n));
});
check('disabledStore', async ({ p, btn, see }) => {
  await p.goto(edit);
  await p.getByRole('switch').tap();
  await p.locator('#title').fill('不写磁盘');
  await see(/未暂存|暂存已关闭/);
  let prompt = false;
  p.once('dialog', async (d) => {
    prompt = d.type() === 'beforeunload';
    await d.dismiss();
  });
  await p.reload({ timeout: 1300 }).catch((e) => {
    if (!prompt) throw e;
  });
  assert.ok(prompt);
  await btn('返回').tap();
  await btn('继续编辑').tap();
  assert.equal(await p.locator('#title').inputValue(), '不写磁盘');
});
check('resumeAndJobs', async ({ p, see, state }) => {
  state.strategy = { current_version_id: 12 };
  state.versions = [{ formula_text: 'C>O', id: 12, formula_profile: tdx, strategy_id: 7 }];
  await p.route('**/strategies?*', (r) =>
    r.fulfill({ json: { code: 0, data: { items: [{ id: 7, author_id: 71, title: '重复记录' }] } } }),
  );
  await p.goto('/strategies/7/edit');
  await p.locator('#title').fill('编辑中的记录');
  await see(/已暂存到本机/);
  state.jobs = ['QUEUED', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED'].map((status, i) => ({
    status,
    id: i + 1,
    user_id: 71,
    name: '回测' + i,
    created_at: i,
  }));
  await p.goto(home);
  await see('编辑中的记录');
  assert.equal(await p.locator('.resume-card article').count(), 1);
  const links = p.locator('.research-page a[href^="/backtests/"]');
  assert.deepEqual(await links.evaluateAll((els) => els.map((e) => e.pathname)), [
    '/backtests/2',
    '/backtests/1',
    '/backtests/5',
  ]);
  await links.first().tap();
  await p.waitForURL('**/backtests/2');
});
check('zeroAndDate', async ({ p, btn, see, calls }) => {
  await p.goto(screen + '?date=2026-12-10');
  await btn('开始选股').tap();
  await see('样本0');
  const day = p.getByLabel('选股交易日');
  await day.fill('2026-12-09');
  await day.press('Enter');
  await see(/条件已修改/);
  assert.ok(await p.getByText(/全部加入自选/).isDisabled());
  await btn('恢复上次条件').tap();
  const max = p.getByRole('spinbutton').first();
  await max.fill('20');
  await max.blur();
  await see(/条件已修改/);
  assert.ok(await p.getByText(/全部加入自选/).isDisabled());
  assert.equal(calls.filter((x) => x.path === '/formulas/screen').length, 1);
});
check('slowStorage', async ({ p, btn, see, count }) => {
  await p.addInitScript(() => {
    if (!location.search.includes('draft=')) return;
    const open = indexedDB.open.bind(indexedDB);
    IDBFactory.prototype.open = (...args) => {
      const req = open(...args);
      return new Proxy(req, {
        set(target, key, value) {
          if (key === 'onsuccess') {
            target.onsuccess = () => setTimeout(value, 900);
            window.storagePending = true;
          } else target[key] = value;
          return true;
        },
        get(target, key) {
          return target[key];
        },
      });
    };
  });
  await p.goto(screen);
  await btn('开始选股').tap();
  await see('样本0');
  await btn('用此公式新建策略').tap();
  await p.waitForFunction(
    () =>
      location.pathname === '/strategies/new' &&
      document.querySelector('.cm-content')?.textContent.includes('CLOSE'),
  );
  const draftURL = p.url();
  await p.locator('#title').fill('延迟恢复');
  await see(/已暂存到本机/);
  await p.goto(draftURL);
  await p.waitForFunction(() => window.storagePending);
  assert.equal(await p.locator('#title:enabled').count(), 0, 'must not edit while recovering');
  await p.waitForFunction(() => document.querySelector('#title')?.value === '延迟恢复');
  await btn('保存版本').tap();
  await p.waitForURL('**/7/edit', { timeout: 12000 });
  assert.equal(count('/versions'), 1);
});
check('rankingTap', async ({ p }) => {
  const periods = [];
  await p.route('**/rankings?*', (route) => {
    const period = Number(new URL(route.request().url()).searchParams.get('period'));
    periods.push(period);
    const item = {
      rank: 1,
      strategy_name: '测试周期' + period,
      strategy_id: 100 + period,
      author_name: '作者',
      total_return: 0.12,
    };
    return route.fulfill({ json: { code: 0, data: { items: [item] } } });
  });
  await p.goto(home);
  const item = (period) => p.getByRole('link', { name: '测试周期' + period });
  await item(6).waitFor();
  for (const [label, period] of [
    ['近1年', 5],
    ['近3月', 3],
  ]) {
    await p.getByText(label, { exact: true }).first().tap();
    await item(period).waitFor();
  }
  assert.deepEqual(periods, [6, 5, 3]);
  await item(3).tap();
  await p.waitForURL('**/strategies/103');
});
