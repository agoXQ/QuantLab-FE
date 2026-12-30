import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

// Run from TestPortfolioWorkflow with QL_PORTFOLIO_FE set.
check('portfolio-gateway', async ({ p }) => {
  const gateway = process.env.QL_PICKER_GATEWAY;
  assert.match(gateway, /^http:\/\/127\.0\.0\.1:\d+$/);
  const seen = [];
  await p.route('**/api/v1/research/assets?*', async (route) => {
    const { pathname, search, searchParams } = new URL(route.request().url());
    const response = await route.fetch({ url: gateway + pathname + search });
    seen.push([searchParams.get('scope'), searchParams.get('cursor'), response.status()]);
    await route.fulfill({ response });
  });
  const first = ['mine', 'square'].map(scope => p.waitForResponse(r => {
    const u = new URL(r.url());
    return u.pathname.endsWith('/research/assets') && u.searchParams.get('scope') === scope;
  }));
  await p.goto('/portfolios/new');
  await Promise.all(first);
  for (const scope of ['mine', 'square']) {
    assert.deepEqual(seen.find(row => row[0] === scope), [scope, '0', 200]);
  }
  const input = p.locator('.box .ant-select').first();
  await input.click();
  await p.getByText(/私有A/).first().waitFor();
  assert.ok(seen.some(([scope, cursor, status]) => scope === 'square' && cursor === '100' && status === 200));
  await input.locator('input').fill('公开C');
  await p.getByText(/公开C/).first().waitFor();
});
