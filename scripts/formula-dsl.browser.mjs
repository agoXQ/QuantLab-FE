import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const legacy = 'quantlab_v1';
const tdx = 'tdx_daily_v1';
const fn = (name, description = name, data_dependencies = []) => ({
  name, description, data_dependencies, category: 'Technical', return_type: 'Series',
  params: [{ name: 'X', param_type: 'Series' }],
});

test('DSL reference, completion and diagnostics follow the active backend catalogue', { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  const page = await browser.newPage({
    baseURL: process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173',
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(10_000);
  try {
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
    const common = ['ABS', 'ATR', 'BOLL', 'CCI', 'EMA', 'HHV', 'LLV', 'MA', 'REF', 'RSI', 'SUM'].map(name => fn(name));
    const catalogues = {
      [legacy]: [...common, fn('LONGCROSS', '旧口径交叉说明'), fn('LIVE_LEGACY', '后端新增旧口径函数')],
      [tdx]: [...common, fn('LONGCROSS', '兼容口径交叉说明'), fn('FINDSTR'), fn('FINANCE', '盘后财务字段', ['stock_daily_metric']), fn('HYSYL', '盘后行业市盈率', ['tdx_daily', 'tdx_member'])],
    };
    const catalogueRequests = [];
    const validationRequests = [];
    let wrongCatalogueSent = false;
    let releaseTDX;
    const tdxResponse = new Promise(resolve => { releaseTDX = resolve; });
    let signalTDX;
    const tdxRequested = new Promise(resolve => { signalTDX = resolve; });
    let signalLegacyValidation;
    const legacyValidationStarted = new Promise(resolve => { signalLegacyValidation = resolve; });
    let releaseLegacyValidation;
    const legacyValidationResponse = new Promise(resolve => { releaseLegacyValidation = resolve; });
    await page.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url());
      const profile = url.searchParams.get('formula_profile');
      let data = { items: [] };
      switch (url.pathname) {
        case '/api/v1/users/me': data = { user: { id: 71, username: 'fixture' } }; break;
        case '/api/v1/formulas/functions':
          catalogueRequests.push(profile);
          if (profile === tdx) {
            signalTDX();
            await tdxResponse;
            if (!wrongCatalogueSent) {
              wrongCatalogueSent = true;
              data = { formula_profile: legacy, items: catalogues[legacy] };
              break;
            }
          }
          data = { formula_profile: profile, items: catalogues[profile] };
          break;
        case '/api/v1/formulas/validate': {
          const input = route.request().postDataJSON();
          validationRequests.push(input);
          data = { valid: true, formula_profile: input.formula_profile };
          if (input.formula === 'DAILY_PB' && input.formula_profile === legacy) {
            data = { ...data, valid: false, error: '变量 DAILY_PB 需要配置 DaoShare 日线数据' };
          }
          if (input.formula === 'REFX(C,1)') {
            if (input.formula_profile === legacy) {
              signalLegacyValidation();
              await legacyValidationResponse;
              data = { ...data, valid: false, error: '旧口径延迟校验' };
            } else {
              data = { ...data, valid: false, error: '前视函数 REFX 不可用' };
            }
          }
          break;
        }
        case '/api/v1/markets/securities':
          data = { items: [{ stock_code: '600001.SH', stock_name: '样本证券' }] };
          break;
        case '/api/v1/formulas/evaluate': {
          const input = route.request().postDataJSON();
          assert.equal(input.formula_profile, tdx);
          if (input.formula === 'REFX(C,1)') {
            await route.fulfill({ status: 400, json: { error: '前视函数 REFX 不可用' } });
            return;
          }
          data = { plan_type: 'FILTER', formula_profile: tdx, formula_hash: 'fixture', history_insufficient: ['600001.SH'] };
          break;
        }
      }
      await route.fulfill({ json: { code: 0, data } });
    });

    await page.goto('/strategies/new');
    await page.getByRole('heading', { name: '新建策略' }).waitFor();
    const search = page.getByRole('textbox', { name: '按函数名搜索' });
    assert.equal(await search.count(), 1, 'reference exposes function-name search for the backend directory');
    const reference = page.getByRole('region', { name: 'DSL 参考' });
    await reference.getByText('共 13 个函数').waitFor();
    await reference.getByRole('button', { name: '下一页' }).click();
    await reference.getByText('第 2 / 2 页').waitFor();
    await search.fill(' longcross ');
    await reference.getByText('旧口径交叉说明').waitFor();
    await reference.getByText('第 1 / 1 页').waitFor();
    await search.fill('live_legacy');
    await reference.getByText('后端新增旧口径函数').waitFor();
    await reference.getByText('字段', { exact: true }).click();
    await reference.getByRole('textbox', { name: '按字段名搜索' }).fill('daily_pb');
    await reference.getByText('没有匹配的字段').waitFor();
    await reference.getByText('函数', { exact: true }).click();
    await search.fill('longcross');

    const editor = page.locator('.cm-content').first();
    await editor.fill('DAILY_PB');
    await page.getByText('变量 DAILY_PB 需要配置 DaoShare 日线数据', { exact: true }).waitFor();
    await editor.fill('REFX(C,1)');
    await legacyValidationStarted;
    await page.getByRole('radio', { name: '通达信日线兼容' }).check();
    await tdxRequested;
    await reference.getByText('正在加载函数目录').waitFor();
    assert.equal(await reference.getByText('旧口径交叉说明').count(), 0);
    await page.getByText('前视函数 REFX 不可用', { exact: true }).waitFor();
    releaseLegacyValidation();
    assert.ok(validationRequests.some(req => req.formula_profile === tdx && req.formula === 'REFX(C,1)'));
    await page.getByText('前视函数 REFX 不可用', { exact: true }).waitFor();
    assert.equal(await page.getByText('旧口径延迟校验', { exact: true }).count(), 0);
    await editor.fill('FIND');
    await editor.press('Control+Space');
    assert.equal(await page.getByRole('option', { name: /FINDSTR/ }).count(), 0);

    releaseTDX();
    await reference.getByText('后端函数目录的口径与当前选择不一致').waitFor();
    assert.equal(await reference.getByText('旧口径交叉说明').count(), 0);
    await reference.getByRole('button', { name: /^重\s*试$/ }).click();
    await reference.getByText('兼容口径交叉说明').waitFor();
    await search.fill('hysyl');
    await reference.getByText('tdx_daily').waitFor();
    await reference.getByText('tdx_member').waitFor();
    await editor.press('End');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: /FINDSTR/ }).waitFor();
    await editor.press('Enter');
    assert.match(await editor.textContent(), /^FINDSTR\(/);
    await reference.getByText('字段', { exact: true }).click();
    await reference.getByRole('textbox', { name: '按字段名搜索' }).fill('daily_pb');
    await reference.getByText('DAILY_PB', { exact: true }).waitFor();
    await reference.getByText('函数', { exact: true }).click();

    await search.fill('longcross');
    await page.getByRole('radio', { name: 'QuantLab 原口径' }).check();
    await reference.getByText('旧口径交叉说明').waitFor();
    assert.deepEqual(catalogueRequests, [legacy, tdx, tdx], 'warm catalogues remain independent');

    await page.goto('/formulas/sandbox');
    await page.getByRole('radio', { name: '通达信日线兼容' }).check();
    await page.locator('.cm-content').fill('HYSYL()>0');
    await page.getByRole('combobox', { name: '搜索股票代码或名称' }).click();
    await page.getByText('600001.SH 样本证券', { exact: true }).last().click();
    await page.getByRole('button', { name: '执行试算' }).click();
    await page.getByText('日线字段或历史数据不足').waitFor();
    await page.getByRole('region', { name: '试算结果' }).getByText('600001.SH', { exact: true }).waitFor();
    await page.locator('.cm-content').fill('REFX(C,1)');
    await page.getByRole('button', { name: '执行试算' }).click();
    await page.getByText('试算失败').waitFor();
    assert.equal(await page.getByText('日线字段或历史数据不足').count(), 0);
  } catch (error) {
    await page.screenshot({ path: join(tmpdir(), 'quantlab-formula-dsl-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
});
