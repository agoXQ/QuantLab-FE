import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const baseURL = process.env.COMMUNITY_BASE_URL || 'http://127.0.0.1:5198';
assert.match(baseURL, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch();
try {
  for (const formula_profile of ['quantlab_v1', 'tdx_daily_v1']) {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(8000);
    const expression = 'CLOSE>MA(CLOSE,5)\nAND VOL>0';
    await page.addInitScript(() =>
      localStorage.setItem(
        'quantlab-auth',
        JSON.stringify({ state: { isAuthenticated: true, userId: 3, accessToken: 'fixture' }, version: 0 }),
      ),
    );
    const writes = [];
    await page.route('**/api/v1/**', async (r) => {
      const { pathname: p } = new URL(r.request().url());
      let data = { items: [] };
      if (p.endsWith('/formula-source'))
        data = {
          content_id: 1,
          name: '同名公式',
          expression,
          formula_profile,
          rule_type: 'stock_select',
          revision: 'rev1',
          can_screen: true,
          can_train: true,
        };
      if (p.endsWith('calendar')) data.items = [{ trade_date: '2026-01-05', is_open: true }];
      if (r.request().method() === 'POST' && (p.endsWith('/screen') || p.endsWith('/trainings'))) {
        writes.push(r.request().postDataJSON());
        return r.fulfill({
          status: 409,
          json: { code: 20007, reason: 'SOURCE_CHANGED', message: '来源已变更' },
        });
      }
      return r.fulfill({ json: { code: 0, data } });
    });
    page.on('pageerror', (e) => console.log(e.message));
    for (const [i, route] of ['/formulas/screener', '/trainings'].entries()) {
      await page.goto(route + '?community_id=1');
      try {
        await page
          .getByText(/社区公式 · 同名公式/)
          .first()
          .waitFor();
        assert.equal(writes.length, i);
        await page
          .getByRole('button', { name: i ? '查找可练习的行情' : '开始选股' })
          .first()
          .click();
        await page
          .getByText(/来源已变更/)
          .first()
          .waitFor();
        assert.equal(writes.length, i + 1);
        assert.equal(writes[i][i ? 'formula_text' : 'formula'], expression);
        assert.equal(writes[i].formula_profile, formula_profile);
        assert.deepEqual(writes[i].community_source, { content_id: 1, revision: 'rev1' });
      } catch (e) {
        console.log(writes, (await page.locator('body').innerText()).slice(0, 600));
        throw e;
      }
    }
    await page.close();
    console.log(formula_profile, 'screen and training OK');
  }
} finally {
  await browser.close();
}
