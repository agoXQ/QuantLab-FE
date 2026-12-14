import assert from 'node:assert/strict';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173';

test('desktop and mobile link only completed historical replays and keep old tasks frozen', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(6000);
    await page.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
      state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true }, version: 0,
    })));
    const items = ['succeeded', 'blocked', 'failed', 'cancelled', 'queued'].map((status, i) => ({
      id: i + 1, strategy_id: 7, formula_profile: 'quantlab_v1', start_date: '2025-06-02', end_date: '2025-06-11',
      status: ['COMPLETED', 'FAILED', 'COMPLETED', 'CANCELLED', 'QUEUED'][i],
      replay_migration: {
        source_job_id: i + 1, target_job_id: i === 1 ? undefined : i + 10, status,
        reason: ['','snapshot_unverifiable','execution_failed','cancelled',''][i],
      },
    }));
    await page.route('**/api/v1/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith('/backtests') ? { items } : path.endsWith('/backtests/10')
        ? { job: { ...items[0], id: 10, formula_profile: 'tdx_daily_v1' }, config: {} }
        : { items: [] };
      await route.fulfill({ json: { code: 0, data } });
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 920 });
      await page.goto('/backtests');
      await page.getByText('2025-06-02', { exact: false }).first().waitFor();
      const result = page.getByRole('button', { name: '重算结果' });
      assert.equal(await result.count(), 1);
      assert.equal(await page.getByRole('button', { name: /取\s*消|重\s*试/ }).count(), 0);
      for (const label of ['没有原回测的固定行情与交易日快照。', '重算执行失败', '原回测已取消', '重算排队中']) {
        await page.getByText(label, { exact: false }).first().waitFor();
      }
      await result.click();
      await page.waitForURL('**/backtests/10');
      await page.getByRole('button', { name: '查看原回测' }).waitFor();
    }
  } finally {
    await browser.close();
  }
});
