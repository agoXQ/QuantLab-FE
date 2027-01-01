import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const { COMMUNITY_BASE_URL: baseURL, COMMUNITY_GATEWAY: gateway, COMMUNITY_TEST_C: token } = process.env;
for (const url of [baseURL, gateway]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch();
const page = await browser.newPage({ baseURL, viewport: { width: 1095, height: 978 } });
page.setDefaultTimeout(9000);
await page.addInitScript(
  (accessToken) =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({ state: { isAuthenticated: true, userId: 3, accessToken }, version: 0 }),
    ),
  token,
);
const polls = [];
await page.route('**/api/v1/**', async (r) => {
  const { pathname, search } = new URL(r.request().url());
  if (!pathname.startsWith('/api/v1/community/'))
    return r.fulfill({ json: { code: 0, data: { items: [] } } });
  if (pathname.endsWith('prediction-polls')) polls.push(search);
  await r.fulfill({ response: await r.fetch({ url: gateway + pathname + search }) });
});
try {
  await page.goto('/community?board=stock');
  await page.getByText(/50.0%/).nth(3).waitFor();
  assert.equal(polls.length, 1);
  assert.equal(new URLSearchParams(polls[0]).get('ids').split(',').length, 2);
  await page.getByRole('button', { name: '看涨', exact: true }).first().click();
  await page.getByText('你已投看涨').nth(1).waitFor();
  assert.equal(await page.getByText(/66.7%/).count(), 2);
  await page.reload();
  await page.getByText('你已投看涨').nth(1).waitFor();
  assert.equal(await page.getByRole('button', { name: '看跌', exact: true }).count(), 0);
  console.log('three-account shared vote OK');
} finally {
  await browser.close();
}
