import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, preview } from 'vite'
import { chromium } from 'playwright'

const built = process.env.SQL_TEST_DIST === '1'
const server = built
  ? await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      optimizeDeps: { include: ['@codemirror/lang-sql', '@codemirror/commands'] },
      server: { host: '127.0.0.1', port: 0 },
    })
if (!built) await server.listen()
const baseURL = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const prefix = '/api/v1/admin/sql/'
const secret = 'QL_SQL_PRIVATE_5bc9'
const targets = ['demo', 'other'].map((targetId) => ({
  targetId,
  database: targetId + '_db',
  env: 'prod',
  writeEnabled: true,
}))
const columns = [
  { name: 'id', type: 'bigint', insertable: true, updatable: false },
  { name: 'note', type: 'text', insertable: true, updatable: true },
]
const table = {
  schema: 'public',
  table: 'demo_note',
  columns,
  primaryKey: ['id'],
  actions: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
}
const future = () => new Date(Date.now() + 60000).toISOString()
const query = 'SELECT id, note FROM public.demo_note WHERE id = 42'
const update = "UPDATE public.demo_note SET note='" + secret + "' WHERE id=42"
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function scenario(id, run) {
  if (process.argv[2] && process.argv[2] !== id) return
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6500)
  const s = { access: true, role: 'admin', calls: [], logs: [], history: [], errors: [], urls: [] }
  const count = (key) => s.calls.filter((c) => c.key === key).length
  const last = (key) => s.calls.findLast((c) => c.key === key)?.body
  page.on('console', (m) => s.logs.push(m.text()))
  page.on('pageerror', (e) => s.errors.push(e.message))
  page.on('request', (r) => s.urls.push(r.url()))
  await page.addInitScript(() => {
    let clip = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          clip = text
        },
        readText: async () => clip,
      },
    })
    if (!localStorage.getItem('quantlab-auth'))
      localStorage.setItem(
        'quantlab-auth',
        JSON.stringify({
          state: { userId: 7, accessToken: 'demo', refreshToken: 'refresh', isAuthenticated: true },
          version: 0,
        }),
      )
  })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === new URL(baseURL).origin ? route.continue() : route.abort(),
  )
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    const reply = (data, status = 200) =>
      route.fulfill({ status, json: { code: 0, request_id: randomUUID(), data } })
    const fail = (status, reason) =>
      route.fulfill({ status, json: { code: status, reason, request_id: randomUUID(), message: secret } })
    if (!path.startsWith(prefix)) {
      if (path.endsWith('/quota-admin')) return reply({ enabled: !!s.quota })
      if (path.endsWith('/users/7') && s.renew && req.headers().authorization === 'Bearer demo')
        return fail(401, 'LOGIN_REQUIRED')
      if (path.endsWith('/users/token/refresh')) {
        if (s.renew) return reply({ user_id: 7, access_token: 'next', refresh_token: 'new-refresh' })
        s.errors.push('unexpected refresh')
      }
      if (path.endsWith('/users/7')) return reply({ user: { id: 7, nickname: 'demo' } })
      return reply({ enabled: false, items: [] })
    }
    const key = path.slice(prefix.length),
      headers = req.headers(),
      body = req.postDataJSON()
    s.calls.push({ key, headers, body })
    assert.equal(req.method(), 'POST')
    assert.equal(headers['x-quantlab-control'], '1')
    assert.match(headers.authorization, /^Bearer (demo|next)$/)
    if (!['access', 'open'].includes(key)) assert.match(headers['x-sql-session'], /^session/)
    switch (key) {
      case 'access':
        return s.legacy ? fail(404, 'NOT_FOUND') : reply({ enabled: s.access })
      case 'open':
        return reply({
          role: s.role,
          session: 'session' + randomUUID(),
          expiresAt: future(),
          targets: targets.map((t) => ({ ...t, writeEnabled: !s.off })),
        })
      case 'catalog': {
        if (s.catalog === 'fail') return fail(503, 'TARGET_UNAVAILABLE')
        return reply({
          target: { ...targets.find((t) => t.targetId === body.targetId), writeEnabled: !s.off },
          tables: s.catalog === 'empty' ? [] : [table, { ...table, table: 'tags' }],
        })
      }
      case 'query': {
        const { sql } = body
        if (s.queryFail) return fail(...s.queryFail)
        if (s.precision)
          return reply({
            operationId: randomUUID(),
            columns: [columns[0], columns[0]],
            rows: [
              ['9223372036854775807', '0.000000000000000001'],
              ['9223372036854775806', null],
            ],
            returned: 2,
            truncated: false,
            elapsedMs: 4,
          })
        const rows = sql.includes('99')
          ? []
          : sql.includes('many')
            ? Array.from({ length: 500 }, (_, i) => [
                String(i + 1),
                i ? null : '<img src=x onerror=alert(1)>',
              ])
            : [['42', '待核对']]
        await delay(s.slow ? 500 : 75)
        return reply({
          operationId: randomUUID(),
          columns,
          rows,
          returned: rows.length,
          truncated: rows.length === 500,
          elapsedMs: 11,
        })
      }
      case 'preview': {
        const action = body.sql.trim().split(' ')[0].toUpperCase()
        s.op = {
          operationId: randomUUID(),
          actorId: '7',
          targetId: body.targetId,
          schema: 'public',
          table: 'demo_note',
          action,
          state: 'PREVIEWED',
          affected: 1,
          createdAt: future(),
          updatedAt: future(),
        }
        s.history.unshift(s.op)
        return reply({
          ...s.op,
          target: targets[0],
          changes: [
            {
              key: s.generated ? {} : { id: '42' },
              before: action === 'INSERT' ? null : { note: '待核对' },
              after: action === 'DELETE' ? null : { note: secret },
              generated: s.generated ? ['id'] : [],
            },
          ],
          confirmation: 'confirmation-' + s.op.operationId,
          expiresAt: future(),
        })
      }
      case 'cancel':
        s.op.state = 'CANCELLED'
        return reply(s.op)
      case 'confirm':
        if (s.confirmFail) return fail(...s.confirmFail)
        if (s.drop) return route.abort('failed')
        if (s.expired) return fail(401, 'LOGIN_REQUIRED')
        s.op.state = 'COMMITTED'
        return reply(s.op)
      case 'history':
        return reply({ items: s.history, nextCursor: null })
      case 'status':
        s.op.state = s.status ?? 'COMMITTED'
        return reply(s.op, ['UNKNOWN', 'EXECUTING'].includes(s.op.state) ? 202 : 200)
      case 'revoke':
        return reply({ revoked: true })
      default:
        throw new Error('Unexpected path')
    }
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const see = (text) => page.getByText(text, { exact: false }).first().waitFor()
  const edit = async (sql) => {
    const editor = page.locator('.cm-content')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(sql)
  }
  try {
    await run(page, s, { button, see, edit, count, last })
    assert.deepEqual(s.errors, [])
    const stored = await page.evaluate(async () => {
      const cache = await caches.keys()
      const stores = await indexedDB.databases()
      return JSON.stringify([localStorage, sessionStorage, history.state, cache, stores])
    })
    for (const token of [
      secret,
      'confirmation-',
      ...s.calls.map((c) => c.headers['x-sql-session']).filter(Boolean),
      'SELECT id, note',
    ]) {
      assert(![...s.logs, ...s.urls, stored].some((v) => v.includes(token)), 'sensitive marker')
    }
    console.log('PASS SQL', id)
  } catch (err) {
    console.error('FAIL SQL', id, err.stack)
    process.exitCode = 1
  } finally {
    await page.close()
  }
}
try {
  await scenario('4.1', async (p, s, { see, count }) => {
    s.role = 'reader'
    await p.goto('/admin')
    await p
      .getByText(/管理首页|无权访问管理后台/)
      .first()
      .waitFor()
    assert.equal(
      await p.locator('a[href="/admin/sql"]').count(),
      2,
      'SQL-only admin should have navigation and home card',
    )
    await p.locator('nav a[href="/admin/sql"]').click()
    await see('只读')
    assert.equal(count('open'), 1)
    assert(!s.urls.some((u) => u.endsWith('/dashboard')))
    await p.locator('a[href="/admin"]').first().click()
    await see('管理首页')
    assert.equal(count('revoke'), 1)
    s.access = false
    await p.goto('/admin/sql')
    await see('无权访问')
    assert.equal(count('open'), 1)
    s.quota = true
    s.legacy = true
    await p.goto('/admin')
    await see('MCP 回测额度')
    assert.equal(await p.locator('a[href="/admin/sql"]').count(), 0)
    await p.goto('/admin/sql')
    await see('不可用')
  })
  await scenario('4.2', async (p, s, { button, edit, see, count }) => {
    await p.goto('/admin/sql')
    await p.waitForLoadState('networkidle')
    assert.equal(count('catalog'), 1, 'authorized SQL page should load catalog')
    await see('demo_note')
    assert.equal(count('query'), 0)
    await edit(query)
    await button('运行查询').dblclick()
    await see('待核对')
    assert.equal(count('query'), 1)
    await edit(query.replace('42', '99'))
    await p.keyboard.press('Control+Enter')
    await see('0 行')
    assert.equal(await p.getByText('待核对').count(), 0)
    s.queryFail = [504, 'TIMEOUT']
    await button('运行查询').click()
    await see('超时')
    assert.match(await p.locator('.cm-content').innerText(), /99/)
    s.queryFail = null
    await edit('SELECT many FROM public.demo_note')
    await button('运行查询').click()
    await p.locator('#pager').getByText('仅显示前 500 行').waitFor()
    assert.equal(await p.locator('tbody tr').count(), 10)
    assert.equal(await p.locator('td img').count(), 0)
    await button('下一页').click()
    assert.equal(count('query'), 4)
    for (const [width, height] of [
      [1440, 900],
      [1366, 768],
      [1024, 720],
      [820, 768],
      [390, 844],
      [360, 800],
      [320, 690],
    ]) {
      await p.setViewportSize({ width, height })
      await delay(80)
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('#run').getBoundingClientRect().right <= innerWidth,
        ),
        'overflow ' + width,
      )
      if (process.env.SQL_VISUAL_CHECK && [1440, 390, 320].includes(width))
        await p.screenshot({ path: '/private/tmp/ql-sql-' + width + '.png' })
    }
    await p.setViewportSize({ width: 1440, height: 900 })
    s.slow = true
    await edit(query)
    await button('运行查询').click()
    await button('选择数据库').click()
    await p.getByText('other_db', { exact: true }).first().click()
    await delay(600)
    assert(!/待核对|SELECT id/.test(await p.locator('body').innerText()))
    await p.reload()
    await see('demo_note')
    assert.equal(count('query'), 5)
  })
  await scenario('4.3', async (p, s, { button, edit, see, count, last }) => {
    await p.goto('/admin/sql')
    await p.waitForLoadState('networkidle')
    assert.equal(await button('写入').count(), 1, 'admin needs a write mode')
    await button('写入').click()
    await edit(update)
    await p.keyboard.press('Control+Enter')
    await see('尚未写入')
    if (process.env.SQL_VISUAL_CHECK) await p.screenshot({ path: '/private/tmp/ql-sql-review.png' })
    await see('待核对')
    await p.keyboard.press('Escape')
    await delay(120)
    assert.equal(count('cancel'), 1)
    assert.equal(count('confirm'), 0)
    await edit('DELETE FROM public.demo_note WHERE id=42')
    await button('预览变更').click()
    await see('无法撤销')
    await button('取消').click()
    await edit(update)
    await button('预览变更').click()
    await button('确认写入').evaluate((b) => {
      b.click()
      b.click()
    })
    await see('已提交')
    assert.equal(count('confirm'), 1)
    assert.equal(last('confirm').sql, update)
    assert.equal(last('confirm').confirmation, 'confirmation-' + s.op.operationId)
    await button('查询验证').click()
    await see('待核对')
    await button('写入').click()
    await edit(update)
    s.drop = true
    await button('预览变更').click()
    await button('确认写入').click()
    await see('结果待核实')
    await button('核实结果').click()
    await see('已提交')
    assert.deepEqual(last('status'), { operationId: s.op.operationId, resolvePending: true })
    assert.equal(count('confirm'), 2)
    await button('操作记录').click()
    await p.getByRole('dialog').getByText(s.op.operationId).waitFor()
    await p.keyboard.press('Escape')
    s.drop = false
    s.expired = true
    await button('预览变更').click()
    await button('确认写入').click()
    await delay(350)
    assert.equal(count('confirm'), 3)
    assert(!(await p.locator('body').innerText()).includes(secret))
  })

  await scenario('4.1-account', async (p, s, { see, count }) => {
    s.renew = true
    await p.goto('/settings')
    await p.locator('.app-account-toggle').click()
    await p.getByText('管理后台', { exact: true }).click()
    await p.locator('nav a[href="/admin/sql"]').click()
    await see('demo_note')
    assert.equal(s.calls.findLast((c) => c.key === 'open').headers.authorization, 'Bearer next')
    assert.equal(count('query'), 0)
    assert.equal(count('confirm'), 0)
  })
  await scenario('4.1-session', async (p, s, { edit, button, see, count }) => {
    await p.goto('/admin/sql')
    await see('demo_note')
    await button('写入').click()
    await edit(update)
    await button('预览变更').click()
    await see('尚未写入')
    const rotate = async (id) =>
      p.evaluate((userId) => {
        const data = JSON.parse(localStorage.getItem('quantlab-auth'))
        data.state.userId = userId
        data.state.accessToken = 'next'
        const newValue = JSON.stringify(data)
        localStorage.setItem('quantlab-auth', newValue)
        window.dispatchEvent(new StorageEvent('storage', { key: 'quantlab-auth', newValue }))
      }, id)
    await rotate(7)
    await see('demo_note')
    await delay(150)
    assert.equal(count('confirm'), 0)
    assert.equal(count('cancel'), 1)
    assert.equal(count('revoke'), 1)
    assert.equal(s.calls.findLast((c) => c.key === 'open').headers.authorization, 'Bearer next')
    assert(!(await p.locator('body').innerText()).includes(secret))
    await edit(update)
    await rotate(8)
    await delay(200)
    assert.equal(count('open'), 3)
    assert(!(await p.locator('body').innerText()).includes(secret))
    await edit(query)
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
    await delay(100)
    assert.equal(await p.locator('.cm-editor').count(), 0)
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    await see('demo_note')
    assert(!(await p.locator('body').innerText()).includes('SELECT id'))
    s.slow = true
    await edit(query)
    await button('运行查询').click()
    await p.evaluate(() => {
      localStorage.removeItem('quantlab-auth')
      window.dispatchEvent(new StorageEvent('storage', { key: 'quantlab-auth' }))
    })
    await p.waitForURL('**/login**')
    await delay(600)
    assert(!/待核对|SELECT id/.test(await p.locator('body').innerText()))
    assert.equal(count('query'), 1)
  })
  await scenario('4.2-editor', async (p, s, { button, edit, see, count }) => {
    s.catalog = 'fail'
    await p.goto('/admin/sql')
    await see('数据库连接失败')
    s.catalog = 'empty'
    await button('重试').click()
    await see('暂无可用表')
    s.catalog = null
    await p.reload()
    await see('demo_note')
    await p.keyboard.press('/')
    await p.getByLabel('搜索表或字段').fill('demo')
    assert.equal(await p.getByText('tags').count(), 0)
    await p.getByLabel('搜索表或字段').fill('')
    await p.locator('.field').first().click()
    assert.match(await p.locator('.cm-content').innerText(), /"id"/)
    await edit("select 'from value' from public.demo_note")
    await button('格式化 SQL').click()
    assert.match(await p.locator('.cm-content').innerText(), /SELECT 'from value'\nFROM/)
    await p.keyboard.press('ControlOrMeta+z')
    assert.match(await p.locator('.cm-content').innerText(), /select 'from value'/)
    await button('写入').click()
    await edit(update)
    await p.getByText('tags', { exact: true }).click()
    assert(!(await p.locator('.cm-content').innerText()).includes(secret))
    await p.getByText('demo_note', { exact: true }).click()
    assert((await p.locator('.cm-content').innerText()).includes(secret))
    await button('新建查询').click()
    await edit(query)
    s.precision = true
    await button('运行查询').click()
    await see('9223372036854775807')
    await see('0.000000000000000001')
    assert.equal(await p.locator('thead th').count(), 3)
    await p.locator('thead th button').first().click()
    assert.equal(await p.locator('tbody tr').first().locator('td').nth(1).innerText(), '9223372036854775806')

    await button('复制查询结果').click()
    await see('已复制 2 行')
    assert((await p.evaluate(() => navigator.clipboard.readText())).includes('9223372036854775807'))
    await button('放大结果').click()
    await button('还原结果').click()
    assert.equal(count('query'), 1)
  })
  await scenario('4.3-status', async (p, s, { button, edit, see, count }) => {
    await p.goto('/admin/sql')
    await see('demo_note')
    await button('写入').click()
    await edit("INSERT INTO public.demo_note(note) VALUES ('new')")
    s.generated = true
    await button('预览变更').click()
    await see('待生成')
    await button('确认写入').click()
    await see('请按实际主键手动查询验证')
    assert.equal(count('query'), 0)
    s.generated = false
    await edit(update)
    s.confirmFail = [409, 'PREVIEW_STALE']
    await button('预览变更').click()
    await button('确认写入').click()
    await see('数据已变化')
    assert((await p.locator('.cm-content').innerText()).includes(secret))
    s.confirmFail = [504, 'TIMEOUT']
    await button('预览变更').click()
    await button('确认写入').click()
    await see('结果待核实')
    await edit(update + ' ')
    assert(await button('预览变更').isDisabled(), 'unverified write must not be repeated after editing')
    await button('操作记录').click()
    await p.getByRole('dialog').getByText(s.op.operationId).waitFor()
    await button('已发送确认，核实结果').first().click()
    await p
      .locator('dialog .log')
      .filter({ hasText: s.op.operationId })
      .getByText('已提交', { exact: false })
      .waitFor()
    await p.keyboard.press('Escape')
    assert.equal(count('confirm'), 3)
    assert.equal(count('status'), 1)
    assert(await button('预览变更').isEnabled())
  })
  await scenario('4.3-uncertain', async (p, s, { button, edit, see, count, last }) => {
    await p.goto('/admin/sql')
    await see('demo_note')
    await button('写入').click()
    await edit(update)
    for (const failure of [
      [503, 'AUDIT_UNAVAILABLE'],
      [429, 'CAPACITY'],
      [503, 'TARGET_UNAVAILABLE'],
    ]) {
      s.confirmFail = failure
      const sent = count('confirm')
      await button('预览变更').click()
      await button('确认写入').click()
      await see(/结果待核实|审计不可用|请求过多|数据库连接失败/)
      const { operationId } = s.op
      assert(
        (await p.locator('body').innerText()).includes(operationId),
        failure[1] + ' after confirm must keep the original operation ID for verification',
      )
      assert(await button('预览变更').isDisabled())
      if (failure[1] === 'AUDIT_UNAVAILABLE') {
        s.status = 'UNKNOWN'
        const pending = p.waitForResponse((r) => r.url().endsWith(prefix + 'status') && r.status() === 202)
        await button('核实结果').click()
        await pending
        assert.deepEqual(last('status'), { operationId, resolvePending: true })
        assert(await button('预览变更').isDisabled())
        await see('结果待核实')
      }
      s.status = failure[0] === 429 ? 'CANCELLED' : 'COMMITTED'
      await button('核实结果').click()
      await see(failure[0] === 429 ? '已取消' : '已提交')
      assert.deepEqual(last('status'), { operationId, resolvePending: true })
      assert.equal(count('confirm'), sent + 1)
      assert(await button('预览变更').isEnabled())
    }
    s.confirmFail = [403, 'DENIED']
    await button('预览变更').click()
    await button('确认写入').click()
    await see('请重新登录后在操作记录核实结果')
    assert.equal(count('status'), 4)
    const screen = await p.locator('body').innerText()
    for (const value of [secret, s.op.operationId, table.table]) assert(!screen.includes(value))
    await button('重新验证权限').click()
    await see('demo_note')
    assert.equal(count('open'), 2)
    assert.equal(count('status'), 4)
    await button('操作记录').click()
    const log = p.locator('dialog .log').filter({ hasText: s.op.operationId })
    await log.getByRole('button', { name: '已发送确认，核实结果' }).click()
    await log.getByText('已提交', { exact: false }).waitFor()
    assert.deepEqual(last('status'), { operationId: s.op.operationId, resolvePending: true })
    assert.equal(count('confirm'), 4)
  })
  await scenario('4.3-history', async (p, s, { button, see, count }) => {
    await p.goto('/admin/sql')
    await see('demo_note')
    s.history.push({
      operationId: randomUUID(),
      targetId: 'demo',
      actorId: '7',
      action: 'UNKNOWN',
      state: 'EXECUTING',
      createdAt: future(),
      updatedAt: future(),
    })
    await button('操作记录').click()
    await see(s.history[0].operationId)
    assert.equal(await button('查看状态').count(), 1)
    assert.equal(await button('已发送确认，核实结果').count(), 0, 'a read has no write intent to resolve')
    assert.equal(count('status'), 0)
  })
  await scenario('5.1', async (p, s, { see, count }) => {
    s.off = true
    await p.goto('/admin/sql')
    await p.waitForLoadState('networkidle')
    assert.equal(
      await p.locator('button:disabled').filter({ hasText: '写入' }).count(),
      1,
      'write disabled must remain visibly read-only',
    )
    await see('只读')
    assert.equal(count('preview'), 0)
    assert.equal(count('confirm'), 0)
    s.access = false
    await p.reload()
    await see('无权访问')
    assert.equal(count('catalog'), 1)
  })
} finally {
  await browser.close()
  await server.close()
}
