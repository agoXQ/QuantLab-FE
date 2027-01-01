import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1095, height: 978 } });
const url = process.env.COMMUNITY_BASE_URL || 'http://127.0.0.1:5198';
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
await page.addInitScript(() =>
  localStorage.setItem(
    'quantlab-auth',
    JSON.stringify({ state: { userId: 1, accessToken: 'fixture', isAuthenticated: true }, version: 0 }),
  ),
);
const date = '2027-01-01';
let mine = null,
  deleted = false,
  votes = 0,
  deletes = 0,
  checks = 0,
  midnight = false,
  expired = false,
  layout = false;
const records = [1, 2, 3].map((id) => ({
  content: {
    id,
    author_id: id === 2 ? 2 : 1,
    author: { name: '小陈' },
    created_at: 1798761600,
    content_type: id === 3 ? 'formula' : 'stock_prediction',
    title: id === 3 ? '趋势研判' : '博思软件（300525）· 未来 5 个交易日看涨',
    summary: id === 3 ? 'CLOSE>MA(CLOSE,5)' : '我在 2027-01-01 的走势投票中选择了看涨。',
    tags: id === 3 ? ['均线'] : [],
    formula: id === 3 ? { can_screen: true, can_train: true, rule_type: 'stock_select' } : undefined,
  },
}));
const poll = (content_id) => ({
  content_id,
  available: true,
  code: '300525',
  name: '博思软件',
  vote_date: date,
  reason: layout ? '' : '留意成交量',
  author_direction: 'up',
  poll: {
    state: expired ? 'closed' : 'open',
    server_time: date + (midnight ? 'T23:59:58' : 'T18:00:00') + '+08:00',
    closes_at: '2027-01-02T00:00:00+08:00',
    mine,
    up_tenths: mine ? 667 : 500,
    down_tenths: mine ? 333 : 500,
  },
});
await page.route('**/api/v1/**', (r) => {
  const req = r.request(),
    { pathname: p, searchParams: s } = new URL(req.url());
  const ids = (s.get('ids') || '').split(',').map(Number);
  let data = { items: [] };
  if (p.endsWith('/feed'))
    data.items = records.filter(
      ({ content: c }) =>
        (!deleted || c.id !== 1) &&
        (s.get('scope') !== 'mine' || c.author_id === 1) &&
        (s.get('board') !== 'formula' || c.id === 3),
    );
  if (layout && p.endsWith('/feed')) {
    data.items = [
      {
        content: {
          id: 4,
          created_at: 1798761600,
          content_type: 'training',
          title: '训练复盘 · 测试股票',
          author: { name: '小陈' },
          summary: '区间：2025-01-01 → 2025-04-01\n收益：12%\n最大回撤：8%',
        },
      },
      records[0],
      { content: { ...records[2].content, summary: 'CLOSE > MA(CLOSE,10)\nAND VOL > 0' } },
      {
        content: {
          id: 5,
          created_at: 1798761600,
          content_type: 'post',
          title: '今天的行情怎么看？',
          author: { name: '小李' },
        },
      },
    ];
  }
  if (p.endsWith('/reactions'))
    data.items = ids.map((content_id) => ({
      content_id,
      available: true,
      liked: false,
      favorited: false,
      like_count: 0,
      favorite_count: 0,
    }));
  if(p.endsWith('/300525/history')){
    assert.equal(s.get('to'),date)
    data={chart_ready:true,items:[{code:'300525',trade_date:'2026-12-31',open:11,close:12,low:10,high:13,volume:100}]}
  }
  if (p.endsWith('/prediction-polls')) data.items = ids.map(poll);
  if (p.endsWith('/vote')) {
    votes++;
    mine = req.postDataJSON().direction;
    data = poll(1);
  }
  if (req.method() === 'DELETE') {
    deleted = true;
    deletes++;
    return r.abort();
  }
  if (p.endsWith('deletion-state')) {
    checks++;
    data = { content_id: 1, deleted };
  }
  return r.fulfill({ json: { code: 0, data, meta: { has_more: false } } });
});
page.setDefaultTimeout(4000);
try {
  await page.goto(url + '/community');
  await page
    .getByText(/博思软件/)
    .first()
    .waitFor({ timeout: 30000 });
  await page.waitForTimeout(450);
  const text = await page.locator('body').innerText();
  const failures = [];
  for (const [task, ok] of Object.entries({
    2.1: !!(await page.locator('[href*="board=formula"]').count()),
    2.2: text.includes('小陈') && text.includes('均线') && !text.includes('走势投票中'),
    2.3: text.includes('我的发布'),
    2.4: text.includes('50.0%'),
    2.5: /看\s*K\s*线/.test(text),
    2.6: text.includes('公式选股'),
    3.1: (text.match(/50.0%/g) || []).length === 4,
  })) {
    if (!ok) failures.push(task);
  }
  assert.deepEqual(failures, [], text.slice(-500) + ' missing ' + failures);
  const card = page.locator('[data-post]').first();
  assert.equal(await card.evaluate((e) => getComputedStyle(e).paddingTop), '6px');
  await card.getByText(/看\s*K\s*线/).click();
  const modal = page.getByRole('dialog');
  await modal.getByText(/2026-12-31.*开 11.*高 13.*低 10.*收 12/).waitFor();
  await modal.locator('canvas').first().waitFor();
  const chart=await modal.locator('canvas').first().elementHandle();
  await modal.getByRole('button', { name: '看涨', exact: true }).click();
  await modal.getByText(/66.7%/).first().waitFor();
  assert.ok(await chart.evaluate(canvas=>canvas.isConnected));
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(votes, 1);
  assert.equal(await page.getByRole('button', { name: '看跌', exact: true }).count(), 0);
  assert.equal(await page.getByText(/66.7%/).count(), 2);
  await page.getByText('我的发布', { exact: true }).click();
  await card.getByRole('button', { name: /删.*除/ }).click();
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  assert.equal(deletes, 0);
  await card.getByRole('button', { name: /删.*除/ }).click();
  await modal.getByRole('button', { name: /删.*除/ }).click();
  await page.locator('[data-post="1"]').waitFor({ state: 'detached' });
  assert.equal(deletes, 1);
  assert.equal(checks, 1);
  await page.getByRole('link', { name: '公式讨论' }).click();
  await page.locator('[data-post="3"]').waitFor();
  assert.match(page.url(), /board=formula&scope=mine/);
  await page.getByRole('link', { name: '返回社区' }).click();
  await page.locator('[data-post="2"]').waitFor();
  await page.setViewportSize({ width: 360, height: 780 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= 360));
  await page.setViewportSize({ width: 1095, height: 978 });
  layout = true;
  mine = null;
  deleted = false;
  await page.reload();
  await page.getByText(/50.0%/).first().waitFor();
  const fourth = await page.locator('[data-post="5"] h3').boundingBox();
  assert.ok(fourth && fourth.y + fourth.height <= 978);
  console.log('fourth title bottom', fourth.y + fourth.height);
  if (process.env.BOARDS_SCREENSHOT) await page.screenshot({ path: process.env.BOARDS_SCREENSHOT });
  midnight = true;
  await page.reload();
  await page.getByRole('button', { name: '看涨', exact: true }).waitFor();
  expired = true;
  await page.getByText('投票已结束').first().waitFor();
  assert.equal(await page.getByRole('button', { name: '看涨', exact: true }).count(), 0);
  assert.equal(votes, 1);
  console.log('boards interactions OK');
} finally {
  await browser.close();
}
