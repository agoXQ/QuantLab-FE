import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'
let browser, server, baseURL
before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
  await server.listen()
  baseURL = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})
const secret = 'q'.repeat(43)
async function fixture(t, admin = false, member = 1) {
  const context = await browser.newContext({ baseURL, viewport: { width: admin ? 1250 : 375, height: 820 } })
  const page = await context.newPage()
  t.after(() => context.close())
  page.setDefaultTimeout(6000)
  const calls = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (admin)
    await page.addInitScript((userId) => {
      localStorage.setItem(
        'quantlab-auth',
        JSON.stringify({
          state: { userId, accessToken: 'fixture', refreshToken: 'fixture', isAuthenticated: true },
          version: 0,
        }),
      )
      let first = true
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(v) {
            if (first) {
              first = false
              throw Error('blocked')
            }
            window.copied = v
          },
        },
      })
    }, member)
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    let data = {}
    if (path.includes('/password-reset/')) {
      const op = path.split('/').pop()
      calls.push(op)
      assert.equal(req.method(), 'POST')
      assert(!req.url().includes(secret))
      if (op === 'access') data = { enabled: admin }
      if (op === 'lookup')
        data = {
          found: true,
          target_id: '42',
          username_hint: 'p***',
          email_hint: 'u***@example.org',
          eligible: true,
          proof: 'x',
          proof_until: new Date(Date.now() + 300000).toISOString(),
        }
      if (op === 'issue')
        data = {
          link: baseURL + '/reset-password#token=' + secret,
          latest: {
            state: 'PENDING',
            issue_id: 'test',
            expires_at: new Date(Date.now() + 900000).toISOString(),
            next_issue_at: new Date(Date.now() + 60000).toISOString(),
          },
        }
      if (op === 'inspect')
        data = { username_hint: 'p***', expires_at: new Date(Date.now() + 900000).toISOString() }
      if (op === 'complete') return route.abort()
    }
    return route.fulfill({ json: { code: 0, data } })
  })
  t.after(() => assert.deepEqual(errors, []))
  return { page, calls }
}
async function lookup(page) {
  await page.goto('/admin/password-reset')
  await page.getByLabel('注册邮箱').fill('user42@example.org')
  await page.getByRole('button', { name: '查询账号' }).click()
  await page.getByText('u***@example.org', { exact: false }).first().waitFor()
}
test('管理员精确查询，改输入立即清除目标', async (t) => {
  const { page } = await fixture(t, true)
  await lookup(page)
  await page.getByLabel('注册邮箱').fill('different@example.org')
  assert.equal(await page.getByText('u***@example.org', { exact: false }).count(), 0)
})
test('复制失败可以重试一次，成功后收起', async (t) => {
  const { page, calls } = await fixture(t, true)
  await lookup(page)
  await page.getByLabel('核验方式').selectOption('PRIOR_PRIVATE')
  await page.getByLabel('已核验', { exact: false }).check()
  await page.getByLabel('管理员当前密码').fill('synthetic-only')
  await page.getByRole('button', { name: '生成重置链接' }).click()
  const copy = page.getByRole('button', { name: '复制链接' })
  await copy.click()
  await page.getByText(/复制失败/).waitFor()
  await copy.click()
  await page.getByText(/已复制/).waitFor()
  assert.equal(await copy.count(), 0)
  assert.equal(await page.evaluate(() => window.copied), baseURL + '/reset-password#token=' + secret)
  assert.equal(calls.filter((c) => c === 'issue').length, 1)
  assert(!(await page.content()).includes(secret))
})
test('手机预览不消费，输入纠错，响应丢失不重放', async (t) => {
  const { page, calls } = await fixture(t)
  await page.goto('/reset-password#token=' + secret)
  const pass = page.getByLabel('新密码', { exact: true })
  await pass.waitFor()
  assert.equal(new URL(page.url()).hash, '')
  assert(!calls.includes('complete'))
  await pass.fill('password-1')
  await page.getByLabel('确认新密码').fill('password-2')
  const button = page.getByRole('button', { name: '确认重置' })
  await button.click()
  await page.getByText(/不一致/).waitFor()
  assert(!calls.includes('complete'))
  await page.getByLabel('确认新密码').fill('password-1')
  await button.click()
  await page.getByText(/尝试登录/).waitFor()
  assert.equal(calls.filter((c) => c === 'complete').length, 1)
  assert(
    !(await page.evaluate(
      (v) => JSON.stringify([localStorage, sessionStorage, history.state]).includes(v),
      secret,
    )),
  )
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})
test('普通用户不能通过直达路由查询，页面不请求签发权限', async (t) => {
  const { page, calls } = await fixture(t, true, 33)
  await page.goto('/admin/password-reset')
  await page.getByText('无权访问管理后台').waitFor()
  assert.equal(await page.locator('input[type=email]').count(), 0)
  assert.deepEqual(calls, [])
})
test('其他账号打开链接不能看到目标，客户端没有提交入口', async (t) => {
  const { page, calls } = await fixture(t, true)
  await page.route('**/api/v1/password-reset/inspect', (route) =>
    route.fulfill({ status: 409, json: { code: 409, reason: 'ACCOUNT_CONFLICT' } }),
  )
  await page.goto('/reset-password#token=' + secret)
  await page.getByText(/当前登录身份不匹配/).waitFor()
  assert(!calls.includes('complete'))
  assert.equal(await page.locator('input').count(), 0)
  assert.equal(new URL(page.url()).hash, '')
})
test('签发结果未知时清空目标，禁止自动补发', async (t) => {
  const { page } = await fixture(t, true)
  let sent = 0
  await page.route('**/api/v1/admin/password-reset/issue', (route) => {
    sent++
    return route.abort()
  })
  await lookup(page)
  await page.getByLabel('核验方式').selectOption('PRIOR_PRIVATE')
  await page.getByLabel('已核验', { exact: false }).check()
  await page.getByLabel('管理员当前密码').fill('fixture-only')
  await page.getByRole('button', { name: '生成重置链接' }).click()
  await page.getByText(/结果尚未确认/).waitFor()
  assert.equal(sent, 1)
  assert.equal(await page.getByLabel('管理员当前密码').count(), 0)
  assert.equal(await page.getByRole('button', { name: '复制链接' }).count(), 0)
})
test('查询无结果和服务失败均保留输入，反馈不同', async (t) => {
  const { page } = await fixture(t, true)
  let failed = false
  await page.route('**/api/v1/admin/password-reset/lookup', (route) =>
    failed
      ? route.fulfill({ status: 503, json: { code: 503, reason: 'UNAVAILABLE' } })
      : route.fulfill({ json: { code: 0, data: { found: false } } }),
  )
  await page.goto('/admin/password-reset')
  const email = page.getByLabel('注册邮箱'),
    submit = page.getByRole('button', { name: '查询账号' })
  await email.fill('missing@example.org')
  await submit.click()
  await page.getByText(/未找到对应账号/).waitFor()
  failed = true
  await submit.click()
  await page.getByText(/服务暂不可用/).waitFor()
  assert.equal(await email.inputValue(), 'missing@example.org')
  assert.equal(await page.getByLabel('管理员当前密码').count(), 0)
})
test('公开页换账号后丢弃旧表单，同页重开使用当前登录', async (t) => {
  const { page } = await fixture(t, true, 42)
  const auth = []
  await page.route('**/api/v1/password-reset/inspect', (route) => {
    auth.push(route.request().headers().authorization)
    return route.fulfill({ json: { code: 0, data: { username_hint: 'p***' } } })
  })
  await page.goto('/reset-password#token=' + secret)
  await page.getByLabel('新密码', { exact: true }).fill('changed-secret')
  const peer = await page.context().newPage()
  await peer.goto(new URL('/reset-password', page.url()).href)
  await peer.evaluate(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({
        version: 0,
        state: { userId: 43, accessToken: 'new-session', refreshToken: 'new-refresh', isAuthenticated: true },
      }),
    ),
  )
  await page.getByText(/链接无效/).waitFor()
  assert.equal(await page.locator('input').count(), 0)
  await page.goto('/reset-password#token=' + secret)
  await page.getByLabel('新密码', { exact: true }).waitFor()
  assert.deepEqual(auth, ['Bearer fixture', 'Bearer new-session'])
  await peer.close()
})
test('关闭交付弹窗不能取回链接，取消撤销不提交', async (t) => {
  const { page, calls } = await fixture(t, true)
  await lookup(page)
  const issue = page.getByRole('button', { name: '生成重置链接' })
  assert(await issue.isDisabled())
  await page.getByLabel('核验方式').selectOption('PRIOR_PRIVATE')
  await page.getByLabel('已核验', { exact: false }).check()
  await page.getByLabel('管理员当前密码').fill('fixture')
  await issue.click()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByText(/已关闭/).waitFor()
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('button', { name: '撤销链接' }).click()
  assert(!calls.includes('revoke'))
  assert.equal(await page.getByRole('button', { name: '复制链接' }).count(), 0)
  assert(!(await page.content()).includes(secret))
})
