import assert from 'node:assert/strict';
import test from 'node:test';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

test('mixed backend versions disable compatibility and reject a stale compatible save', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL || undefined });
  const page = await browser.newPage();
  page.setDefaultTimeout(6_000);
  try {
    await page.addInitScript(() => {
      localStorage.setItem('quantlab-auth', JSON.stringify({
        state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
        version: 0,
      }));
    });
    let supportsProfiles = false;
    const mutations = [];
    await page.route('**/api/v1/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const profile = url.searchParams.get('formula_profile');
      const data = { items: [] };
      if (url.pathname.endsWith('/formulas/functions') && supportsProfiles) data.formula_profile = profile;
      if (request.method() === 'POST' && url.pathname.includes('/strategies')) mutations.push(url.pathname);
      await route.fulfill({ json: { code: 0, data } });
    });
    const editor = new URL('/strategies/new', process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5173');
    await page.goto(editor.href);
    const compatibility = page.getByRole('radio', { name: '通达信日线兼容' });
    await page.getByText('当前服务尚未开放通达信日线口径').waitFor();
    assert.equal(await compatibility.isDisabled(), true);
    assert.equal(await page.getByRole('radio', { name: 'QuantLab 原口径' }).isEnabled(), true);

    supportsProfiles = true;
    await page.reload();
    await compatibility.check();
    await page.getByPlaceholder('例如：价量趋势选股').fill('混合版本保存保护');
    supportsProfiles = false;
    await page.getByRole('button', { name: '保存草稿' }).click();
    await page.getByText('当前服务无法确认通达信日线口径，策略未保存').waitFor();
    assert.deepEqual(mutations, []);
  } finally {
    await browser.close();
  }
});
