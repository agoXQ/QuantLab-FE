import assert from 'node:assert/strict';
import { check, screen, edit, tdx } from './research-fixture.browser.mjs';
check('1.2', async ({ p, btn, see, state }) => {
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  state.fail = true;
  await btn('开始选股').click();
  await see(/失败|未完成/);
  assert.ok(await p.getByText('样本0').count(), 'failed retry must preserve history');
});
check('1.3', async ({ p, btn, see, state }) => {
  state.versionOwner = 11;
  await p.goto(screen + '?strategy_id=7&version_id=12');
  await see('测试策略');
  assert.ok(await btn('开始选股').isDisabled(), 'foreign version must block run');
});
check('1.4', async ({ p, btn, see }) => {
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  await btn('套用主力资金示例').click();
  assert.equal(await p.locator('button:enabled').filter({ hasText: '全部加入自选' }).count(), 0);
});
check('1.5', async ({ p, btn, see }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(screen);
  await see('股票池');
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const box = await btn('开始选股').boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 795 && box.height >= 44, JSON.stringify(box));
});
check('1.6', async ({ p, btn, see }) => {
  await p.goto(screen);
  await see('股票池');
  assert.match(await p.locator('body').innerText(), /尚未执行/);
  await btn('开始选股').click();
  await see('样本0');
  await btn('套用主力资金示例').click();
  await btn('恢复上次条件').click();
  await see('全部加入自选');
});
const name = (p) => p.getByLabel('策略名称', { exact: false }).first();
const write = async (p) => {
  await p.goto(edit);
  await name(p).fill('研究甲');
  await p.waitForTimeout(1500);
};
check('2.1', async ({ p }) => {
  await write(p);
  assert.ok(
    await p.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'quantlab-research')),
  );
  const result = await p.evaluate(async () => {
    const db = await import('/src/features/research/editor/draftDb.ts');
    const [a] = await db.listDrafts(71);
    const [x, y] = await Promise.all([db.putDraft(a), db.putDraft(a)]);
    return [x.draftId !== y.draftId, (await db.listDrafts(99)).length];
  });
  assert.deepEqual(result, [true, 0]);
});
check('2.2', async ({ p, count }) => {
  await write(p);
  assert.match(await p.locator('body').innerText(), /已暂存到本机/);
  assert.equal(count('/strategies'), 0);
});
check('2.3', async ({ p, btn }) => {
  await write(p);
  await p.reload();
  await btn('恢复本机草稿').waitFor();
  assert.equal(await p.locator('#rule-formula_text').count(), 0, '草稿决定前不开放空白编辑区');
  await btn('恢复本机草稿').click();
  assert.equal(await name(p).inputValue(), '研究甲');
});
check('2.4', async ({ p, btn }) => {
  await p.addInitScript(() => {
    indexedDB.open = () => {
      throw Error('disabled');
    };
  });
  await p.goto(edit);
  await name(p).fill('未保护');
  await p.locator('a[href="/workspace"]').first().click();
  await p.waitForTimeout(400);
  assert.ok(await btn('继续编辑').count(), 'navigation needs prompt');
  await btn('继续编辑').click();
  assert.equal(await name(p).inputValue(), '未保护');
});
check('2.5', async ({ p, btn }) => {
  await write(p);
  await p.locator('.app-account-toggle').click();
  await p.getByText('退出登录', { exact: true }).click();
  await p.waitForTimeout(450);
  assert.ok(await btn('确认退出').count());
  await btn('确认退出').click();
  await p.waitForURL('**/welcome');
  assert.equal(
    await p.evaluate(
      async () => (await (await import('/src/features/research/editor/draftDb.ts')).listDrafts(71)).length,
    ),
    0,
  );
});
async function prepare(p) {
  await p.goto(edit);
  await name(p).fill('测试买入');
  await p.locator('.cm-content').first().fill('C>O');
  await p.waitForTimeout(250);
}
const save = (p) =>
  p
    .getByRole('button', { name: /保存版本|保存草稿/ })
    .first()
    .click();
check('3.1', async ({ p }) => {
  await p.goto(edit);
  await name(p).waitFor();
  assert.equal(await p.locator('.wb-categories button').count(), 7);
  assert.equal(await p.locator('.cm-content:visible').count(), 1);
});
check('3.2', async ({ p, state, count }) => {
  state.invalid = true;
  await prepare(p);
  await save(p);
  await p.waitForTimeout(650);
  assert.equal(count('/strategies'), 0);
  assert.match(await p.locator('body').innerText(), /选股规则.*错误表达式/);
});
check('3.3', async ({ p, state, count }) => {
  state.rejectVersion = true;
  await prepare(p);
  await save(p);
  await p.waitForTimeout(500);
  await save(p);
  await p.waitForTimeout(450);
  assert.equal(count('/strategies'), 1);
});
check('3.4', async ({ p, state, count }) => {
  state.rejectVersion = true;
  await prepare(p);
  await save(p);
  await p.waitForTimeout(500);
  await save(p);
  await p.waitForTimeout(450);
  assert.equal(count('/versions'), 1);
  assert.match(await p.locator('body').innerText(), /核对/);
});
check('3.5', async ({ p, btn, count }) => {
  await prepare(p);
  await p.getByRole('button', { name: /发布/ }).first().click();
  await p.waitForTimeout(400);
  assert.equal(count('/strategies'), 0);
  await btn('返回修改').click();
  await save(p);
  await p.waitForURL('**/7/edit');
});
check('3.6', async ({ p, btn, count }) => {
  await prepare(p);
  assert.equal(await btn('保存并配置回测').count(), 0);
  await btn('保存版本').click();
  await p.waitForURL('**/7/edit');
  await btn('策略回测').click();
  await p.locator('#wb-start').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(count('/versions'), 1);
  await p.goto('/strategies/7/backtest?version_id=12');
  await p.waitForURL('**/7/backtest?version_id=12');
  assert.equal(count('/backtests'), 0);
});
check('3.7', async ({ p, btn, see }) => {
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  assert.ok(await btn('用此公式新建策略').count());
  await btn('用此公式新建策略').click();
  await p.waitForFunction(
    () =>
      document.querySelector('.cm-content')?.textContent.includes('CLOSE') &&
      location.pathname === '/strategies/new',
  );
  assert.ok(!p.url().includes('CLOSE'));
});
check('4.2', async ({ p, see }) => {
  await write(p);
  await p.goto('/workspace');
  await see('热门策略');
  await p.waitForTimeout(350);
  assert.ok(await p.getByText('研究甲', { exact: true }).count());
  await p.getByText('继续编辑', { exact: true }).first().click();
  await p.waitForFunction(() => document.querySelector('#title')?.value === '研究甲');
});
check('4.3', async ({ p, see, state, calls }) => {
  state.jobs = ['FAILED', 'COMPLETED', 'QUEUED', 'RUNNING'].map((status, id) => ({
    id: id + 1,
    user_id: 71,
    name: '任务' + id,
    status,
    created_at: 1234,
  }));
  await p.goto('/workspace');
  await see('热门策略');
  await p.waitForTimeout(350);
  assert.deepEqual(
    await p.locator('a[href^="/backtests/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))),
    ['/backtests/4', '/backtests/3', '/backtests/2'],
  );
  assert.equal(calls.filter((x) => x.path === '/backtests').length, 1);
});
check('4.4', async ({ p, see }) => {
  await p.setViewportSize({ width: 360, height: 800 });
  await p.goto('/workspace');
  await see('热门策略');
  const body = await p.locator('body').innerText();
  assert.ok(
    body.includes('继续研究') &&
      body.indexOf('继续研究') < body.indexOf('快捷工具') &&
      body.indexOf('快捷工具') < body.indexOf('活跃策略'),
  );
});
check('5.1', async ({ p, btn, see, count }) => {
  await p.goto('/workspace');
  await p.getByText('用示例试一次选股').click();
  await see('股票池');
  assert.match(await p.locator('body').innerText(), /示例公式/);
  assert.equal(count('/formulas/screen'), 0);
  await btn('开始选股').click();
  await see('样本0');
  await btn('套用主力资金示例').click();
  await btn('开始选股').click();
  await btn('用此公式新建策略').click();
  await p.waitForFunction(
    () =>
      document.querySelector('.cm-content')?.textContent.includes('MAIN_') &&
      location.pathname === '/strategies/new',
  );
  await name(p).fill('联调');
  await p.locator('.app-desktop-brand').click();
  await p.getByText('继续编辑').first().click();
  await p.waitForFunction(() => document.querySelector('#title')?.value === '联调');
  await btn('保存版本').click();
  await p.waitForURL('**/7/edit');
  await btn('策略回测').click();
  await p.locator('#wb-start').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(count('/versions'), 1);
  await p.goto('/strategies/7/backtest?version_id=12');
  await p.waitForURL('**/7/backtest?version_id=12');
  assert.equal(count('/publish') + count('/backtests'), 0);
});
check('5.2', async ({ p, btn, see, state, count }) => {
  state.items = 23;
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  await p.getByText('全部加入自选', { exact: false }).click();
  await see('加入全部');
  await p.locator('.app-desktop-brand').evaluate((el) => el.click());
  await p.waitForTimeout(550);
  assert.equal(await btn('加入全部').count(), 0);
  assert.equal(count('/watchlist'), 0);
  await p.goto(edit);
  await name(p).fill('隐私');
  await p.waitForTimeout(950);
  await p.evaluate(() => localStorage.removeItem('quantlab-auth'));
  await p.evaluate(() =>
    window.dispatchEvent(new StorageEvent('storage', { key: 'quantlab-auth', newValue: null })),
  );
  await p.waitForTimeout(500);
  assert.equal(await p.locator('#title').count(), 0);
});
check('5.3', async ({ p, see }) => {
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1366, 768],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    for (const [url, label] of [
      ['/workspace', '热门策略'],
      [edit, '策略研究工作台'],
      [screen, '股票池'],
    ]) {
      await p.goto(url);
      await see(label);
      await p.waitForTimeout(250);
      const metrics = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        Array.from(
          document.querySelectorAll(
            '.research-page button.ant-btn,.research-page button[role=switch],.research-page .ant-select:not(.ant-select-disabled),.research-page .ant-picker',
          ),
        )
          .filter((el) => el.offsetWidth && (el.offsetHeight < 44 || el.offsetWidth < 44))
          .map((el) => [el.className, el.offsetWidth, el.offsetHeight]),
      ]);
      assert.ok(metrics[0] <= width, url + width + JSON.stringify(metrics));
      assert.deepEqual(metrics[1], [], url + width + JSON.stringify(metrics));
    }
  }
});
check('performance', async ({ p, btn, see }) => {
  await p.goto(edit);
  await name(p).waitFor();
  const timings = await p.evaluate(async () => {
    const title = document.querySelector('#title');
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const commit = new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (document.body.innerText.includes('已暂存到本机')) {
            observer.disconnect();
            clearTimeout(timeout);
            resolve(performance.now() - start);
          }
        });
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(Error('write timeout'));
        }, 3000);
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(title, String(i));
      title.dispatchEvent(new Event('input', { bubbles: true }));
      samples.push(await commit);
    }
    return samples.sort((a, b) => a - b);
  });
  console.log('draft P95, max ms', timings[28], timings[29]);
  assert.ok(timings[29] <= 2000);
  await p.goto(screen + '?stocks=' + Array.from({ length: 1000 }, (_, i) => String(600000 + i)).join(','));
  await btn('开始选股').click();
  await see('样本0');
  const samples = await p.evaluate(async () => {
    const input = document.querySelector('textarea');
    const startValue = input.value;
    const button = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent.includes('全部加入自选'),
    );
    const values = [];
    for (let i = 0; i < 60; i++) {
      const start = performance.now();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(
        input,
        i % 2 ? startValue : startValue.slice(7),
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(requestAnimationFrame);
      // Even a return to the original input must stay read-only until a fresh run.
      if (!button.disabled) throw Error('stale selection');
      if (i % 2 === 0) values.push(performance.now() - start);
    }
    return values.sort((a, b) => a - b);
  });
  await btn('开始选股').click();
  await p.locator('button:enabled').filter({ hasText: '全部加入自选' }).waitFor();
  console.log('1000 codes P95, max ms', samples[28], samples[29]);
  assert.ok(samples[28] <= 100);
});
check('mobile', async ({ p, btn, see }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  assert.ok(await btn('返回条件').count());
  assert.ok(await p.getByRole('button', { name: /查看.*样本0/ }).count());
  await btn('返回条件').click();
});
check('keyboard', async ({ p, btn }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(edit);
  const ref = btn('函数参考');
  await ref.focus();
  await p.keyboard.press('Enter');
  await p.getByRole('dialog').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.waitForTimeout(450);
  assert.ok(await ref.evaluate((e) => document.activeElement === e));
  await name(p).focus();
  await p.setViewportSize({ width: 390, height: 420 });
  await p.waitForTimeout(200);
  const box = await name(p).boundingBox();
  assert.ok(box.y >= 50 && box.y + box.height < 320, JSON.stringify(box));
});
check('storageExit', async ({ p, btn }) => {
  await p.addInitScript(() => {
    indexedDB.open = () => {
      throw Error('disabled');
    };
  });
  await p.goto(edit);
  await name(p).fill('未保护');
  await p.locator('.app-account-toggle').click();
  await p.getByText('退出登录', { exact: true }).click();
  await btn('确认退出').click();
  await p.waitForTimeout(500);
  assert.ok(p.url().endsWith('/welcome') || (await btn('仍然退出').count()), 'logout must remain available');
});
check('inflight', async ({ p, btn, see, state, count }) => {
  await p.goto(screen);
  await btn('开始选股').click();
  await see('样本0');
  state.items = 2;
  let release;
  const barrier = new Promise((r) => {
    release = r;
  });
  await p.route('**/formulas/screen', async (r) => {
    await barrier;
    await r.fallback();
  });
  await btn('开始选股').click();
  await btn('套用主力资金示例').click();
  const response = p.waitForResponse('**/formulas/screen');
  release();
  await (await response).finished();
  await see('样本0');
  await see(/上次结果 · 只读/);
  assert.equal(count('/screen'), 2);
  assert.equal(await p.getByText('样本1').count(), 0, 'late result must not replace the first success');
  assert.ok(await p.getByText(/全部加入自选/).isDisabled());
  state.plan = 'SIGNAL';
  await btn('开始选股').click();
  await see('SIGNAL');
  assert.equal(await btn('用此公式新建策略').count(), 0);
});
check('saveRace', async ({ p, btn, see, count }) => {
  await prepare(p);
  let release;
  const barrier = new Promise((r) => {
    release = r;
  });
  await p.route('**/strategies/7/versions', async (r) => {
    await barrier;
    await r.fallback();
  });
  const hit = p.waitForRequest('**/strategies/7/versions');
  await save(p);
  await hit;
  await name(p).fill('更新中的标题');
  release();
  await see('已保存先前内容');
  assert.equal(await name(p).inputValue(), '更新中的标题');
  await btn('保存版本').click();
  await p.waitForURL('**/7/edit');
  assert.equal(count('/versions'), 1);
});
check('conflict', async ({ p, btn, state, count }) => {
  state.strategy = { current_version_id: 12 };
  state.versions = [{ formula_text: 'C>O', id: 12, formula_profile: tdx, strategy_id: 7 }];
  await p.goto('/strategies/7/edit');
  await name(p).fill('未提交');
  await p.getByText(/已暂存到本机/).waitFor();
  state.strategy.current_version_id = 15;
  await p.reload();
  await btn('恢复本机草稿').click();
  assert.ok(await btn('保存版本').isDisabled());
  await btn('另存为新策略').click();
  await p.waitForURL('**/new?draft=*');
  await p.waitForFunction(() => document.querySelector('#title')?.value === '未提交');
  assert.equal(count('/versions'), 0);
});
check('logoutEpoch', async ({ p }) => {
  await write(p);
  assert.ok(
    await p.evaluate(async () => {
      const db = await import('/src/features/research/editor/draftDb.ts');
      const [d] = await db.listDrafts(71);
      await db.clearDrafts(71);
      try {
        await db.putDraft(d);
        return false;
      } catch {
        return (await db.listDrafts(71)).length === 0;
      }
    }),
  );
});
check('contrast', async ({ p, see }) => {
  for (const [path, label] of [
    ['/workspace', '用示例试一次选股'],
    [edit, '策略研究工作台'],
    [screen, '股票池'],
  ]) {
    await p.goto(path);
    await see(label);
    if (path === screen) {
      const ready = p.locator('button[aria-label="开始选股"]:enabled');
      await ready.waitFor();
      await ready.evaluate(button => Promise.all(button.getAnimations().map(a => a.finished)));
    }
    const ratios = await p
      .locator('.research-page .ant-btn-primary:visible,.research-page .research-actions [role=status]')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const lum = (rgb) =>
            rgb
              .match(/[\d.]+/g)
              .slice(0, 3)
              .reduce((acc, v, i) => {
                const x = Number(v) / 255;
                return (
                  acc +
                  [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
                );
              }, 0);
          let el = node;
          while (el.parentElement && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)')
            el = el.parentElement;
          const a = lum(getComputedStyle(el).backgroundColor),
            b = lum(getComputedStyle(node).color);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }),
      );
    assert.ok(ratios.length && ratios.every((x) => x >= 4.5), path + JSON.stringify(ratios));
  }
});

check('workspace-http', async ({ p }) => {
  await p.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }));
  await p.goto('/workspace');
  const blank = p.locator('a[href*="/strategies/new?blank="]').first();
  await blank.or(p.getByText('页面渲染出错')).first().waitFor();
  assert.equal(await p.getByText('页面渲染出错').count(), 0, await p.locator('body').innerText());
  assert.match(await blank.getAttribute('href'), /blank=[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i);
  await blank.click();
  await name(p).fill('HTTP 草稿');
  await p.getByText(/已暂存到本机/).first().waitFor();
  await p.goto('/workspace');
  await p.getByText('HTTP 草稿', { exact: true }).first().waitFor();
});
