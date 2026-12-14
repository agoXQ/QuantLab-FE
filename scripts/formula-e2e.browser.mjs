import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const run = promisify(execFile);
const baseURL = process.env.QUANTLAB_BROWSER_URL;
const backend = process.env.QUANTLAB_BACKEND_ROOT;
assert.equal(new URL(baseURL).hostname, '127.0.0.1', 'use the isolated loopback Vite/Gateway');
assert.ok(backend && process.env.FORMULA_E2E_FIXTURE_DSN, 'set the backend root and local fixture DSN');

const legacy = 'quantlab_v1';
const tdx = 'tdx_daily_v1';
const code = '000001';
const signalDate = '2025-06-05';

const plainExpression = 'LONGCROSS(C,O,2)';
const expression = plainExpression + ' AND FINANCE(46)>50';

async function fixture(phase, source = '') {
  await run('go', ['test', './app/formula/tests', '-run', '^TestPostgres_FormulaE2EFixture$', '-count=1'], {
    cwd: backend,
    env: { ...process.env, FORMULA_E2E_PHASE: phase, FORMULA_E2E_SOURCE: String(source) },
  });
}

test('real gateway, browser, PostgreSQL and replay agree on the version and snapshot', { timeout: 120_000 }, async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(10_000);
  let token;
  const request = async (path, data, status) => {
    const response = await page.request.fetch('/api/v1' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      data,
    });
    const raw = await response.json();
    if (status) {
      assert.equal(response.status(), status, JSON.stringify(raw));
      return raw;
    }
    assert.ok(response.ok(), `${path} returned ${response.status()}: ${JSON.stringify(raw)}`);
    assert.ok(raw.code === undefined || raw.code === 0, `${path}: ${JSON.stringify(raw)}`);
    return raw.data ?? raw;
  };
  const job = (id) => request(`/backtests/${id}`).then(response => response.job);
  const waitJob = async (id, expected) => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const result = await job(id);
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(result.status)) {
        assert.equal(result.status, expected, JSON.stringify(result));
        return result;
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.fail(`job ${id} never reached ${expected}`);
  };
  const evaluate = (formula, profile = tdx, date = signalDate, snapshot) =>
    request('/formulas/evaluate', {
      formula, formula_profile: profile, universe: [code], as_of_date: date, daily_snapshot_id: snapshot,
    });
  const screen = (formula, profile = tdx, date = signalDate, snapshot) =>
    request('/formulas/screen', {
      formula, formula_profile: profile, universe_filter: { stock_codes: [code] }, as_of_date: date,
      daily_snapshot_id: snapshot,
    });
  const trades = async (id) => (await request(`/backtests/${id}/trades`)).items ?? [];
  const fillDate = trade => trade && new Date(trade.trade_time * 1000).toISOString().slice(0, 10);
  const createBacktest = (strategy_id, version_id) => request('/backtests', {
    strategy_id, version_id, start_date: '2025-06-02', end_date: '2025-06-11',
    execution_mode: 'rebalance', rebalance_period: 'daily',
  }).then(result => result.job_id);
  const selected = result => (result.items ?? []).filter(item => item.selected).map(item => item.stock_code);

  try {
    const username = 'tdxe2e' + Date.now();
    const email = username + '@example.com';
    const password = 'IsolatedBrowserFixture123';
    await request('/users/register', { username, email, password });
    const login = await request('/users/login', { email, password });
    token = login.access_token;
    await page.addInitScript((auth) => localStorage.setItem('quantlab-auth', JSON.stringify({ state: auth, version: 0 })), {
      accessToken: token, refreshToken: login.refresh_token, userId: login.user_id, isAuthenticated: true,
    });

    const old = await request('/strategies', { title: '默认口径端到端', category: '选股' });
    const oldVersion = await request(`/strategies/${old.strategy_id}/versions`, { formula_text: plainExpression });
    assert.equal((await request(`/strategies/versions/${oldVersion.version_id}`)).version.formula_profile, tdx);
    const catalogue = await request('/formulas/functions');
    assert.equal(catalogue.formula_profile,tdx);
    assert.equal(catalogue.items.length,159);
    const denied = await request('/formulas/evaluate', {formula:plainExpression,formula_profile:legacy,universe:[code],as_of_date:signalDate},400);
    assert.equal(denied.reason,'FORMULA_PROFILE_RETIRED');
    assert.deepEqual((await evaluate(plainExpression)).selection,[code]);
    assert.deepEqual(selected(await screen(plainExpression)),[code]);
    // Exercise the real research workflow without submitting a backtest.
    await page.goto('/workspace')
    await page.locator('.research-page a[href="/formulas/screener"]').click()
    await page.goto('/formulas/screener?stocks='+code+'&date='+signalDate)
    const runScreen=page.getByRole('button',{name:'开始选股'})
    const formula=page.locator('.cm-content').first()
    await formula.fill('C>O')
    await runScreen.click()
    const convert=page.getByRole('button',{name:'用此公式新建策略'})
    await convert.waitFor()
    const filterExpression='C>O AND VOL>0'
    assert.equal((await screen(filterExpression)).plan_type,'FILTER')
    await formula.fill(filterExpression)
    await page.getByText(/条件已修改/).waitFor()
    await runScreen.click()
    await convert.click()
    await page.waitForFunction(text=>location.pathname==='/strategies/new'&&document.querySelector('.cm-content')?.textContent===text,filterExpression)
    await page.getByPlaceholder('例如：价量趋势选股').fill('隔离工作流')
    await page.getByText(/已暂存到本机/).waitFor()
    await page.locator('.app-desktop-brand').click()
    await page.getByText('继续编辑',{exact:true}).first().click()
    await page.waitForFunction(()=>document.querySelector('#title')?.value==='隔离工作流')
    await page.getByRole('button',{name:'保存并配置回测'}).click()
    await page.waitForURL('**/backtest?version_id=*')
    const chosen=Number(new URL(page.url()).searchParams.get('version_id'))
    assert.equal((await request('/strategies/versions/'+chosen)).version.formula_text,filterExpression)
    assert.equal(((await request('/backtests')).items??[]).length,0)
    console.log('Workspace -> screen -> restore -> configure confirmed',chosen)
    await page.goto('/strategies/new');
    await page.getByRole('heading',{name:'新建策略'}).waitFor();
    assert.equal(await page.getByRole('radio',{name:/通达信日线兼容|QuantLab 原口径/}).count(),0);
    await page.getByPlaceholder('例如：价量趋势选股').fill('兼容口径端到端');
    await page.locator('.cm-content').first().fill(expression);
    await page.getByRole('button', { name: '保存版本' }).click();
    await page.waitForURL(/\/strategies\/\d+\/edit$/);
    const strategyId = Number(new URL(page.url()).pathname.split('/').at(-2));
    const [version] = (await request(`/strategies/${strategyId}/versions`)).items;
    assert.equal(version.formula_profile, tdx);
    assert.equal(version.formula_text, expression);

    const trial = await evaluate(expression);
    const fixed = trial.daily_snapshot_id;
    assert.ok(Number(fixed) > 0);
    assert.deepEqual(trial.selection, [code]);
    const firstScreen = await screen(expression);
    assert.deepEqual(selected(firstScreen), trial.selection);
    assert.equal(firstScreen.daily_snapshot_id, fixed);
    assert.equal(firstScreen.data_version, 'formula-e2e-v1');
    assert.equal(firstScreen.formula_hash, trial.formula_hash);
    const futureReference = 'REFDATE(C,1250612)';
    assert.equal((await evaluate(futureReference)).values?.[0]?.value, null);

    await page.getByRole('button',{name:'查看详情'}).click()
    await page.getByRole('link', { name: '试算此版本' }).click();
    const date = page.getByPlaceholder('选择日期');
    await date.fill(signalDate);
    await date.press('Enter');
    await page.getByRole('combobox', { name: '搜索股票代码或名称' }).click();
    await page.getByText('000001 回归样本', { exact: true }).last().click();
    const trialResponse = page.waitForResponse(response => response.url().endsWith('/formulas/evaluate'));
    await page.getByRole('button', { name: '执行试算' }).click();
    const browserTrial = await (await trialResponse).json();
    assert.equal(browserTrial.formula_profile, tdx);
    assert.equal(browserTrial.daily_snapshot_id, fixed);
    await page.getByRole('region', { name: '试算结果' }).getByText(code, { exact: true }).waitFor();

    await page.goto(`/formulas/screener?strategy_id=${strategyId}&version_id=${version.id}&date=${signalDate}`);
    await page.waitForFunction((formula) => document.querySelector('.cm-content')?.textContent === formula, expression);
    const screenResponse = page.waitForResponse(response => response.url().endsWith('/formulas/screen'));
    await page.getByRole('button', { name: '开始选股' }).click();
    const browserScreen = await (await screenResponse).json();
    assert.equal(browserScreen.formula_profile, tdx);
    assert.deepEqual(selected(browserScreen), trial.selection);
    await page.getByText('回归样本', { exact: true }).waitFor();

    const originalId = await createBacktest(strategyId, version.id);
    const original = await waitJob(originalId, 'COMPLETED');
    assert.equal(original.formula_profile, tdx);
    assert.equal(original.daily_snapshot_id, fixed);
    const originalTrades = await trades(originalId);
    assert.equal(originalTrades[0]?.stock_code, code);
    assert.equal(fillDate(originalTrades[0]), '2025-06-06', 'the signal executes at the next trading open');
    const defaultId = await createBacktest(old.strategy_id, oldVersion.version_id);
    assert.equal((await waitJob(defaultId, 'COMPLETED')).formula_profile, tdx);
    assert.equal(fillDate((await trades(defaultId))[0]), '2025-06-06');

    await fixture('retain-original',originalId);
    let retryId;
    await fixture('prices-off');
    try {
      retryId = await createBacktest(strategyId, version.id);
      const firstAttempt = await waitJob(retryId, 'FAILED');
      assert.equal(firstAttempt.daily_snapshot_id, fixed);
    } finally {
      await fixture('prices-on');
    }

    await fixture('future');
    assert.deepEqual((await evaluate(expression)).selection, trial.selection);
    assert.deepEqual(selected(await screen(expression)), trial.selection);
    assert.equal((await evaluate(futureReference)).values?.[0]?.value, null);
    assert.equal((await evaluate('C', tdx, '2025-06-12')).values?.[0]?.value, 1000, 'future row was inserted');
    assert.match((await request('/formulas/evaluate', {
      formula: 'REFX(C,1)', formula_profile: tdx, universe: [code], as_of_date: signalDate,
    }, 400)).error, /前视/);

    await fixture('correction');
    const corrected = await evaluate(expression);
    assert.notEqual(corrected.daily_snapshot_id, fixed);
    assert.deepEqual(corrected.selection ?? [], []);
    assert.deepEqual(selected(await screen(expression)), []);
    assert.deepEqual((await evaluate(expression, tdx, signalDate, fixed)).selection, trial.selection);
    assert.deepEqual(selected(await screen(expression, tdx, signalDate, fixed)), trial.selection);

    await request(`/backtests/${retryId}/retry`, {});
    const replayed = await waitJob(retryId, 'COMPLETED');
    assert.equal(replayed.daily_snapshot_id, fixed);
    assert.equal(replayed.formula_profile, tdx);
    const tradeKey = ({ stock_code, trade_time, price, quantity, commission }) => ({ stock_code, trade_time, price, quantity, commission });
    assert.deepEqual((await trades(retryId)).map(tradeKey), originalTrades.map(tradeKey));
    const dsn = process.env.FORMULA_E2E_FIXTURE_DSN;
    const migration = () => run('go',['run','./cmd/formula-profile-migrate','-entity','backtest_job','-source-job',String(originalId),'-apply'],{
      cwd:backend,env:{...process.env,QUANTLAB_PROFILE_MIGRATION_DSN:dsn,QUANTLAB_REPLAY_MARKET_DSN:dsn},
    });
    await migration();
    const source = await job(originalId);
    assert.equal(source.formula_profile,legacy);
    const targetId = source.replay_migration.target_job_id;
    assert.ok(targetId && targetId !== originalId);
    await migration();
    assert.equal((await job(originalId)).replay_migration.target_job_id,targetId);
    const target = await waitJob(targetId,'COMPLETED');
    assert.equal(target.formula_profile,tdx);
    assert.equal(target.daily_snapshot_id,fixed);
    assert.equal(target.replay_migration.source_job_id,originalId);
    assert.deepEqual((await trades(targetId)).map(tradeKey), originalTrades.map(tradeKey));
    assert.deepEqual(await trades(originalId),originalTrades);
    await page.goto(`/backtests/${originalId}`);
    await page.getByText('通达信重算已完成',{exact:true}).waitFor();
    await page.getByRole('button',{name:'查看重算任务'}).click();
    await page.waitForURL('**/backtests/'+targetId);
    const correctedId = await createBacktest(strategyId, version.id);
    assert.equal((await waitJob(correctedId, 'COMPLETED')).daily_snapshot_id, corrected.daily_snapshot_id);
    assert.deepEqual(await trades(correctedId), []);

    await page.goto(`/backtests/${retryId}`);
    await page.getByText('通达信日线兼容', { exact: true }).waitFor();
    await page.getByText(fixed, { exact: true }).first().waitFor();
    console.log(`Signals ${signalDate}; fills 2025-06-06; fixed snapshot ${fixed}, corrected ${corrected.daily_snapshot_id}`);
  } catch (error) {
    await page.screenshot({ path: join(tmpdir(), 'quantlab-live-formula-e2e-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
});
