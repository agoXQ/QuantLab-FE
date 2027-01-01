import { chromium } from 'playwright'
import { preview } from 'vite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const origin = 'https://console.invalid',
  api = process.env.RESET_HTTP,
  mode = process.env.RESET_CASE
const accessToken = readFileSync(0, 'utf8')
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/)
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const dist = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch()
try {
  const calls = []
  const errors = []
  async function role(admin) {
    const page = await browser.newPage({ viewport: { width: admin ? 1280 : 390, height: 850 } })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (err) => errors.push(err.name))
    if (admin)
      await page.addInitScript((accessToken) => {
        localStorage.setItem(
          'quantlab-auth',
          JSON.stringify({
            state: { userId: 1, accessToken, refreshToken: 'fixture', isAuthenticated: true },
            version: 0,
          }),
        )
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            async writeText(value) {
              window.transfer = value
            },
          },
        })
      }, accessToken)
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url())
      if (url.origin !== origin) {
        errors.push('third-party')
        return route.abort()
      }
      if (url.pathname.startsWith('/api/v1/')) {
        if (!url.pathname.includes('/password-reset/'))
          return route.fulfill({ json: { code: 0, data: { enabled: false } } })
        const op = url.pathname.split('/').pop()
        calls.push(op)
        assert.equal(url.search, '')
        const res = await route.fetch({ url: api + url.pathname, headers: { ...req.headers(), origin } })
        assert.equal(res.headers()['cache-control'], 'no-store')
        if (op === 'complete' && mode === 'lost') return route.abort()
        return route.fulfill({ response: res })
      }
      const res = await route.fetch({ url: dist + url.pathname })
      await route.fulfill({ response: res })
    })
    return page
  }
  const admin = await role(true)
  await admin.goto(origin + '/admin/password-reset')
  await admin.getByLabel('注册邮箱').fill('user42@example.org')
  await admin.getByRole('button', { name: '查询账号' }).click()
  await admin.getByLabel('核验方式').selectOption('PRIOR_PRIVATE')
  await admin.getByLabel('已核验', { exact: false }).check()
  await admin.getByLabel('管理员当前密码').fill('prior-password')
  await admin.getByRole('button', { name: '生成重置链接' }).click()
  await admin.getByRole('button', { name: '复制链接' }).click()
  await admin.getByText(/已复制/).waitFor()
  const link = await admin.evaluate(() => window.transfer)
  assert(link.startsWith(origin + '/reset-password#token='))
  assert(
    !(await admin.evaluate(
      (v) =>
        [JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.body.innerHTML].some((x) =>
          x.includes(v),
        ),
      link.split('=')[1],
    )),
  )
  if (mode === 'revoke') {
    admin.once('dialog', (d) => d.accept())
    await admin.getByRole('button', { name: '撤销链接' }).click()
    await admin.getByText('链接已撤销。').waitFor()
  }
  const user = await role(false)
  await user.goto(link)
  if (mode === 'revoke') {
    await user.getByText(/链接无效/).waitFor()
    assert.equal(await user.locator('input').count(), 0)
  } else {
    await user.getByLabel('新密码', { exact: true }).fill('browser-new-password')
    assert.equal(new URL(user.url()).hash, '')
    await user.getByLabel('确认新密码').fill('browser-new-password')
    await user.getByRole('button', { name: '确认重置' }).click()
    await user.getByText(mode === 'lost' ? /尝试登录/ : /密码已重置/).waitFor()
    assert.equal(calls.filter((c) => c === 'complete').length, 1)
    await user.goto(link)
    await user.getByText(/链接无效/).waitFor()
  }
  assert.equal(calls.filter((c) => c === 'issue').length, 1)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
