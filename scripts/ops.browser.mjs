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
  p.setDefaultTimeout(3500)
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
    if (path.endsWith('/access'))
      return state.legacy
        ? route.fulfill({ status: 404 })
        : reply({ enabled: state.ops })
    if (state.deny)
      return route.fulfill({
        status: 403,
        json: { code: 403, message: 'denied' },
      })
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
  await scenario('3.1 roles', async (p, s, go) => {
    for (const [ops, quota] of [
      [true, false],
      [false, true],
      [true, true],
      [false, false],
    ]) {
      Object.assign(s, { ops, quota, legacy: !ops && quota })
      await go('admin')
      await p
        .getByText(
          ops ? '监控看板' : quota ? 'MCP 回测额度' : '无权访问管理后台',
          { exact: true },
        )
        .first()
        .waitFor()
      assert.equal((await p.locator('a[href="/admin/logs"]').count()) > 0, ops)
      assert.equal((await p.locator('a[href="/admin/mcp"]').count()) > 0, quota)
    }
    await go('admin/logs')
    await p.getByText('无权访问管理后台').waitFor()
  })
  await scenario('3.2 panels', async (p, s, go) => {
    await go('admin/monitor')
    await p.getByText('56,789').waitFor()
    await p.getByText('数据暂不可用').first().waitFor()
  })
  await scenario('3.3 keyword', async (p, s, go) => {
    await go('admin/logs')
    const input = p.getByRole('textbox', { name: '关键字' })
    await input.fill('slow')
    await input.press('Enter')
    await p.waitForTimeout(80)
    await input.fill('market')
    await input.press('Enter')
    await p.locator('mark').first().waitFor()
    await p.waitForTimeout(400)
    assert.equal(await p.locator('mark').first().innerText(), 'Market')
    assert.equal(await p.locator('img[src=x]').count(), 0)
    assert(!p.url().includes('market'))
  })
  await scenario('3.3 custom time and mobile', async (p, s, go) => {
    await p.setViewportSize({ width: 390, height: 844 })
    await go('admin/logs')
    await p.getByText('自定义').click()
    await p.getByLabel('开始').fill('2026-01-01T08:00')
    await p.getByLabel('结束').fill('2026-01-01T08:15')
    await p.getByRole('button', { name: '搜索', exact: true }).click()
    await p.waitForFunction(() =>
      document.body.innerText.includes('2026-01-01 08:00:00'),
    )
    await p.getByText('/quotes', { exact: false }).first().waitFor()
    assert.match(s.requests.at(-1).start, /T\d+:\d+:\d+/)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390))
  })
  await scenario('4.1 drill and revoke', async (p, s, go) => {
    await go('admin/monitor')
    await p.getByText('查看错误日志', { exact: false }).click()
    await p.getByText('/quotes', { exact: false }).first().waitFor()
    const q = s.requests.at(-1)
    assert.equal(q.start, start)
    assert.equal(q.end, end)
    assert.equal(q.status, '5xx')
    await p.getByText('返回看板', { exact: false }).click()
    await p.getByText('56,789').waitFor()
    s.deny = true
    await p.getByText('刷新', { exact: true }).click()
    await p.getByText('无权访问管理后台').waitFor()
    assert(!(await p.locator('body').innerText()).includes('56,789'))
  })
} finally {
  await b.close()
  await server.close()
}
