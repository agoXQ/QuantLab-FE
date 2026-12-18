// Gateway test injects a synthetic user and a loopback-only API.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright')
const base = process.env.OPS_TEST_API
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const server = await createServer({
  server: {
    host: '127.0.0.1',
    port: 0,
    proxy: {
      '/api': { target: base, headers: { Origin: 'https://test.invalid' } },
    },
  },
})
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  await page.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({
        state: { accessToken: 'test', userId: 7, isAuthenticated: true },
        version: 0,
      }),
    ),
  )
  page.setDefaultTimeout(12000)
  const urls = []
  page.on('request', (r) => urls.push(r.url()))
  await page.goto(server.resolvedUrls.local[0] + 'admin/monitor')
  await page.getByText('查看错误日志', { exact: false }).click()
  await page.locator('details').first().waitFor()
  const field = page.getByLabel('关键字')
  await field.fill('MaRket')
  await field.press('Enter')
  await page.locator('mark').first().waitFor()
  await page.locator('summary').first().click()
  assert((await page.locator('pre').first().textContent()).includes('market'))
  await page.getByText('加载更早记录').click()
  await page.locator('details').nth(100).waitFor()
  await field.fill('QL_TEST_PRIVATE_5bc9')
  await field.press('Enter')
  await page.getByText('没有匹配的日志').waitFor()
  assert(!urls.some((u) => u.includes('QL_TEST_PRIVATE')))
  await page.getByText('返回看板', { exact: false }).click()
  await page.getByText('查看错误日志', { exact: false }).waitFor()
  console.log('PASS browser → Gateway → socket → Loki')
} finally {
  await browser.close()
  await server.close()
}
