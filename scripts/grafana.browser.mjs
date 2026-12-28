import assert from 'node:assert/strict'
import { createServer } from 'vite'
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright')
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const url = server.resolvedUrls.local[0],
  b = await chromium.launch()
const end = '2026-01-01T00:15:00.123456789Z',
  start = '2026-01-01T00:00:00.123456789Z'
const section = {
  state: 'ok',
  rows: [],
  values: {
    requests: 56789,
    http5xx: 12,
    qps: 12.3,
    successPct: 92,
    cpuPct: 31,
    memoryPct: 40,
    rootDiskPct: 45,
  },
  series: {
    qps: [
      [start, 10],
      [end, 12.3],
    ],
  },
}
async function scenario(name, run) {
  const p = await b.newPage()
  p.setDefaultTimeout(4500)
  const state = { ops: true, quota: false, requests: [], deny: false }
  await p.addInitScript(() =>
    localStorage.setItem(
      'quantlab-auth',
      JSON.stringify({
        state: {
          accessToken: 'demo',
          refreshToken: 'demo',
          userId: 7,
          isAuthenticated: true,
        },
        version: 0,
      }),
    ),
  )
  await p.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = req.url()
    assert(!path.includes('market'))
    const reply = (data) => route.fulfill({ json: { code: 0, data } })
    if (path.endsWith('/quota-admin')) return reply({ enabled: state.quota })
    if (path.endsWith('/grafana/access'))
      return reply({ enabled: state.native === true })
    if (path.endsWith('/grafana/tickets'))
      return route.fulfill({ status: 503, json: { code: 503 } })
    if (path.endsWith('/sessions/revoke')) {
      state.revoked = true
      return route.fulfill({ status: 204 })
    }
    if (path.endsWith('/api/v1/admin/sql/access')) return reply({ enabled: false })
    if (path.endsWith('/api/v1/admin/observability/access'))
      return state.legacy
        ? route.fulfill({ status: 404 })
        : reply({ enabled: state.ops })
    if (state.deny)
      return route.fulfill({
        status: 403,
        json: { code: 403, message: 'denied' },
      })
    if (path.endsWith('/dashboard')) {
      state.loads = (state.loads || 0) + 1
      if (state.slow) await state.slow
      if (state.fail) return route.fulfill({ status: 502, json: { code: 502 } })
    }
    if (path.endsWith('/dashboard'))
      return reply({
        start,
        end,
        updatedAt: end,
        sections: {
          traffic: section,
          host: { ...section, state: 'error' },
          api: section,
          tasks: section,
        },
      })
    if (path.endsWith('/logs/search')) {
      const body = req.postDataJSON()
      state.requests.push(body)
      if (body.keyword === 'slow') await new Promise((r) => setTimeout(r, 350))
      return reply({
        start,
        end,
        items: [
          {
            time: start,
            id: 'a',
            kind: 'access',
            status: '502',
            text:
              (body.keyword === 'slow' ? 'late' : 'Market') +
              ' <img src=x> /quotes',
          },
        ],
        nextCursor: null,
        hasMore: false,
      })
    }
    return reply({})
  })
  try {
    await run(p, state, async (path) => {
      await p.goto(url + path)
      await p.locator('.admin-shell').waitFor()
    })
    console.log('PASS', name)
  } catch (e) {
    process.exitCode = 1
    console.error(
      'FAIL',
      name,
      e.message.slice(0, 190),
      (await p.locator('body').innerText()).slice(0, 150),
    )
  } finally {
    await p.close()
  }
}
try {
  await scenario('1.1 auto', async (p, s, go) => {
    await p.clock.install()
    await go('admin/monitor')
    await p.getByText('56,789').waitFor()
    await p.clock.pauseAt(new Date(Date.now() + 1000))
    const n = s.loads
    await p.clock.fastForward(30000)
    await p.waitForTimeout(160)
    assert.equal(s.loads, n + 1)
    const menu = p.getByLabel('自动刷新')
    assert.equal(await menu.inputValue(), '30')
    await menu.selectOption('5')
    let done
    s.slow = new Promise((r) => (done = r))
    await p.clock.fastForward(5100)
    await p.waitForTimeout(160)
    assert.equal(s.loads, n + 2)
    assert(await p.getByText('56,789').isVisible())
    await p.clock.fastForward(30000)
    assert.equal(s.loads, n + 2)
    done()
    s.slow = null
    await p.waitForTimeout(150)
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await p.clock.fastForward(20000)
    assert.equal(s.loads, n + 2)
    s.fail = true
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: false,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await p.getByText(/数据已过期/).waitFor()
    assert.equal(s.loads, n + 3)
    await p.clock.fastForward(5100)
    await p.waitForTimeout(100)
    assert.equal(s.loads, n + 3)
    await menu.selectOption('0')
    await p.clock.fastForward(60000)
    await p.waitForTimeout(100)
    assert.equal(s.loads, n + 3)
  })
  await scenario('1.1 request budget', async (p, s, go) => {
    await p.clock.install()
    await go('admin/monitor')
    await p.getByText('56,789').waitFor()
    await p.clock.pauseAt(new Date(Date.now() + 1000))
    await p.getByLabel('自动刷新').selectOption('5')
    const n = s.loads
    for (let i = 0; i < 12; i++) {
      await p.clock.fastForward(5000)
      await p.waitForTimeout(125)
    }
    assert.equal(s.loads - n, 12)
  })
  await scenario('1.2 fixed', async (p, s, go) => {
    await go('admin/monitor')
    await p.getByText(/查看错误日志/).click()
    await p.getByText(/返回看板/).click()
    await p.getByText('已固定时间').waitFor()
    await p.getByText('恢复实时').click()
    await p.getByLabel('自动刷新').waitFor()
    await go('admin')
    await p.getByText('56,789').waitFor()
    assert.equal(await p.getByLabel('自动刷新').count(), 0)
  })
  await scenario('3.1 grafana', async (p, s, go) => {
    s.native = true
    await go('admin')
    await p.locator('a[href="/admin/grafana"]').first().click()
    await p.getByRole('button', { name: '新窗口打开' }).waitFor()
    await p.getByRole('button', { name: '重新打开' }).waitFor()
    await p.getByText(/Grafana 暂不可用/).waitFor()
    await p.evaluate(() => {
      window.open = () => null
    })
    await p.getByRole('button', { name: '新窗口打开' }).click()
    await p.getByText(/拦截弹窗/).waitFor()
    s.native = false
    await go('admin/grafana')
    await p.getByText('无权访问管理后台').waitFor()
    assert.equal(await p.locator('iframe').count(), 0)
  })
  await scenario('3.2 switch', async (p, s, go) => {
    s.native = true
    await go('admin/grafana')
    await p.getByRole('button', { name: '重新打开' }).waitFor()
    await p.evaluate(() => {
      localStorage.removeItem('quantlab-auth')
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'quantlab-auth' }),
      )
    })
    await p.waitForURL(/login/)
    await p.waitForTimeout(150)
    assert(s.revoked)
    assert.equal(await p.locator('iframe').count(), 0)
  })
} finally {
  await b.close()
  await server.close()
}
