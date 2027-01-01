import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173';
const tdx = 'tdx_daily_v1';
const legacyLabel = 'QuantLab 原口径';
const tdxLabel = '通达信日线兼容';
const expression = 'LONGCROSS(C,O,2)';

test('strategy profile survives library reuse, save, reopening, trial and backtest', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);

  try {
    await page.addInitScript(() => {
      localStorage.setItem('quantlab-auth', JSON.stringify({
        state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
        version: 0,
      }));
    });
    const createdAt = 1780000000;
    const strategy = { id: 7, author_id: 71, title: '策略口径测试', category: '选股', created_at: createdAt };
    const original = { id: 11, version_no: 1, strategy_id: 7, created_at: createdAt, formula_text: 'C>O' };
    const versions = [original];
    const validations = [];
    const explanations = [];
    const trials = [];
    const screens = [];
    const savedLibrary = [];
    const backtests = [];
    let job;
    let replay;
    let newStrategy;
    let initialVersion;
    const library = [
      { id: 21, name: '库中的兼容公式', rule_type: 'stock_select', expression, formula_profile: tdx, created_at: createdAt, updated_at: createdAt },
      { id: 24, name: '待修复旧公式', rule_type: 'stock_select', expression: 'REFX(C,1)', formula_profile: tdx,
        validation_error: '前视函数 REFX 不可用', created_at: createdAt, updated_at: createdAt },
      { id: 22, name: '库中的旧公式', rule_type: 'stock_select', expression: 'C>O', created_at: createdAt, updated_at: createdAt },
    ];
    await page.route('**/api/v1/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/api/v1'.length);
      const method = request.method();
      let data = { items: [] };
      switch (path) {
        case '/users/me': data = { user: { id: 71, username: 'fixture' } }; break;
        case '/strategies/plan-support': data = { version: 2 }; break;
        case '/strategies':
          if (method === 'POST') {
            newStrategy = { ...strategy, ...request.postDataJSON(), id: 8 };
            data = { strategy_id: 8 };
          }
          break;
        case '/strategies/7': data = { strategy }; break;
        case '/strategies/8': data = { strategy: newStrategy }; break;
        case '/strategies/7/versions':
          if (method === 'POST') {
            versions.unshift({ ...request.postDataJSON(), id: 12, version_no: 2, strategy_id: 7, created_at: createdAt });
            data = { version_id: 12 };
          } else {
            data = { items: versions.map(v => ({ ...v, can_view_formula: true })) };
          }
          break;
        case '/strategies/8/versions':
          if (method === 'POST') {
            initialVersion = { ...request.postDataJSON(), id: 13, version_no: 1, strategy_id: 8, created_at: createdAt };
            data = { version_id: 13 };
          } else {
            data = { items: initialVersion ? [initialVersion] : [] };
          }
          break;
        case '/strategies/versions/12': data = { version: versions[0] }; break;
        case '/formulas/library/24': {
          const item = library.find(row => row.id === 24);
          if (method === 'PUT') Object.assign(item, request.postDataJSON(), {id: 24, validation_error: undefined});
          data = {formula: item};
          break;
        }
        case '/formulas/library':
          if (method === 'POST') {
            const entry = { ...request.postDataJSON(), id: 23, created_at: createdAt, updated_at: createdAt };
            savedLibrary.push(entry);
            library.unshift(entry);
            data = { formula: entry };
          } else {
            data = { items: library };
          }
          break;
        case '/formulas/functions':
          data = { formula_profile: new URL(request.url()).searchParams.get('formula_profile'), items: [] };
          break;
        case '/formulas/validate':
          validations.push(request.postDataJSON());
          data = { valid: true, formula_profile: validations.at(-1).formula_profile };
          break;
        case '/formulas/explain':
          explanations.push(request.postDataJSON());
          data = { valid: true, summary: '兼容规则解释', formula_profile: explanations.at(-1).formula_profile };
          break;
        case '/formulas/evaluate':
          trials.push(request.postDataJSON());
          data = { plan_type: 'FILTER', formula_hash: 'fixture', formula_profile: trials.at(-1).formula_profile, selection: ['600001.SH'] };
          break;
        case '/markets/calendar':
          data = { items: [{ trade_date: '2025-01-03', is_open: true }] };
          break;
        case '/formulas/screen':
          screens.push(request.postDataJSON());
          data = { plan_type: 'FILTER', formula_hash: 'screen-fixture', formula_profile: screens.at(-1).formula_profile,
            data_version: 'fixture', universe_size: 1,
            items: [{ stock_code: '600001.SH', stock_name: '样本证券', exchange: 'SSE', selected: true }] };
          break;
        case '/markets/securities':
          data = { items: [{ stock_code: '600001.SH', stock_name: '样本证券' }] };
          break;
        case '/backtests':
          if (method === 'POST') {
            backtests.push(request.postDataJSON());
            const version = versions.find(item => item.id === backtests.at(-1).version_id);
            job = { ...backtests.at(-1), id: 55, status: 'CREATED', formula_profile: version.formula_profile, daily_snapshot_id: '32' };
            data = { job_id: job.id };
          }
          break;
        case '/backtests/55': data = { job, config: { execution_mode: 'trading' } }; break;
        case '/backtests/56': data = { job: { ...job, id: 56, version_id: 11, formula_profile: '', replay_migration: {source_job_id:56,...replay} }, config: {} }; break;
      }
      await route.fulfill({ json: { code: 0, data } });
    });

    const profile = label => page.getByRole('radio', { name: label, exact: true });
    await page.goto('/strategies/7/edit');
    await page.getByRole('heading', { name: '策略研究工作台' }).waitFor();
    assert.equal(await profile(legacyLabel).count()+await profile(tdxLabel).count(), 0);

    const editor = page.locator('.cm-content').first();
    assert.equal(await editor.textContent(), 'C>O');
    await page.locator('.wb-preview').filter({ hasText: '库中的兼容公式' }).click();

    await page.locator('.ant-modal-confirm-btns .ant-btn-primary').click()
    await page.waitForFunction(()=>document.querySelector('.cm-content')?.textContent==='LONGCROSS(C,O,2)')
    assert.equal(await editor.textContent(), expression);
    await page.getByRole('button', { name: '解释规则' }).first().click();
    await page.getByText('兼容规则解释').waitFor();
    assert.equal(explanations.at(-1).formula_profile, tdx);
    if (!validations.some(input => input.formula_profile === tdx && input.formula === expression)) {
      await page.waitForRequest(req => req.url().endsWith('/formulas/validate') &&
        req.postDataJSON()?.formula_profile === tdx && req.postDataJSON()?.formula === expression);
    }

    await page.getByRole('button', { name: '保存版本' }).click();
    await page.getByText('已保存版本 #12').waitFor();
    assert.equal(versions[0].formula_profile, tdx);
    assert.equal(original.formula_profile, undefined);
    const reopenedCatalogue = page.waitForRequest(req => req.url().includes('/formulas/functions'));
    await page.goto('/strategies/7/edit');
    await page.getByRole('heading',{name:'策略研究工作台'}).waitFor();
    assert.equal(new URL((await reopenedCatalogue).url()).searchParams.get('formula_profile'),tdx);
    const revalidate = page.waitForRequest(req => req.url().endsWith('/formulas/validate') &&
      req.postDataJSON()?.formula_profile === tdx && req.postDataJSON()?.formula === expression+' AND C>0');
    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'LONGCROSS(C,O,2)');
    await editor.fill(expression+' AND C>0');
    await revalidate;
    await editor.fill(expression);
    assert.equal(await profile(tdxLabel).count(),0);
    assert.equal(await profile(legacyLabel).count(),0);
    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'LONGCROSS(C,O,2)');

    await page.goto('/strategies/7');
    await page.getByRole('link', { name: '试算选股' }).click();
    await page.waitForURL('**/formulas/sandbox?**');
    await page.getByText('基于策略版本 #12').waitFor();

    await page.getByRole('combobox', { name: '搜索股票代码或名称' }).click();
    await page.getByText('600001.SH 样本证券', { exact: true }).last().click();
    await page.getByRole('button', { name: '执行试算' }).click();
    await page.getByText('试算结果').waitFor();
    assert.equal(trials.at(-1).formula_profile, versions[0].formula_profile);
    assert.equal(trials.at(-1).formula, expression);
    await page.getByRole('region', { name: '试算结果' }).getByText(tdxLabel, { exact: true }).waitFor();

    await page.goto('/strategies/7/backtest?version_id=12');
    await page.getByText(tdxLabel, { exact: true }).waitFor();
    await page.getByRole('button', { name: '开始回测' }).click();
    await page.waitForURL('**/backtests/55');
    await page.getByText(tdxLabel, { exact: true }).waitFor();
    assert.equal(backtests.at(-1).version_id, 12);
    await page.getByText('32', { exact: true }).waitFor();
    for (const [status,reason,label] of [['blocked','snapshot_unverifiable','没有原回测的固定行情与交易日快照。'],['failed','execution_failed','重算失败'],['cancelled','cancelled','原回测已取消。'],['succeeded','','通达信重算已完成']]) {
      replay = {status, reason, target_job_id:status==='succeeded'?55:undefined};
      await page.goto('/backtests/56');
      await page.getByText(label,{exact:true}).waitFor();
    }
    await page.getByRole('button',{name:'查看重算任务'}).waitFor();
    await page.getByText(legacyLabel, { exact: true }).waitFor();

    await page.goto('/formulas/screener?strategy_id=7&version_id=12');

    await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'LONGCROSS(C,O,2)');
    await page.getByRole('button', { name: '开始选股' }).click();
    await page.getByText('样本证券', { exact: true }).waitFor();
    assert.equal(screens.at(-1).formula_profile, versions[0].formula_profile);

    await page.goto('/formulas');
    await page.getByRole('button', { name: '我的公式', exact: true }).click();
    const repairRow = page.getByRole('article').filter({hasText:'待修复旧公式'});
    await repairRow.locator('.anticon-edit').click();
    const repair = page.getByRole('dialog', {name:'编辑公式'});
    await repair.getByText('前视函数 REFX 不可用', {exact:true}).waitFor();
    assert.equal(await repair.locator('.cm-content').innerText(), 'REFX(C,1)');
    await repair.locator('.cm-content').fill('REF(C,1)');
    await repair.getByRole('button', {name:/^保\s*存$/}).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const repaired = library.find(row => row.id === 24);
    assert.equal(repaired.formula_profile,tdx);
    assert.equal(repaired.expression,'REF(C,1)');
    await repairRow.getByText('REF(C,1)',{exact:true}).waitFor();
    await page.reload();
    await repairRow.getByText('REF(C,1)',{exact:true}).waitFor();
    await page.getByRole('button', { name: '新建公式' }).click();
    const libraryDialog = page.getByRole('dialog', { name: '新建公式' });
    await libraryDialog.getByPlaceholder('例如：价量趋势选股').fill('兼容口径公式库保存测试');

    await libraryDialog.locator('.cm-content').fill(expression);
    await libraryDialog.getByText(expression, { exact: true }).waitFor();
    await libraryDialog.getByRole('button', { name: /^保\s*存$/ }).click();
    await page.getByRole('article').getByRole('heading', { name: /^兼容口径公式库保存测试\s/ }).waitFor();
    assert.equal(savedLibrary[0].name, '兼容口径公式库保存测试');
    assert.equal(savedLibrary[0].formula_profile, tdx);

    await page.goto('/strategies/new');

    await page.getByLabel('策略名称', { exact: true }).fill('新的兼容策略');
    await page.locator('.cm-content').first().fill(expression);
    await page.getByRole('button', { name: '保存版本' }).click();
    await page.waitForURL('**/strategies/8/edit');
    assert.equal(initialVersion.formula_profile, tdx);
    assert.equal(initialVersion.formula_text, expression);
  } catch (err) {
    await page.screenshot({ path: join(tmpdir(), 'quantlab-formula-profile-failure.png'), fullPage: true }).catch(() => {});
    throw err;
  } finally {
    await browser.close();
  }
});
