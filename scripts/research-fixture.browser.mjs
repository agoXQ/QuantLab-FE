import test, { before, after } from 'node:test';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());
export const screen = '/formulas/screener',
  edit = '/strategies/new',
  tdx = 'tdx_daily_v1';
export function check(id, fn, touch = false) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) return;
  test(id, async () => {
    const p = await browser.newPage({
      baseURL: process.env.QUANTLAB_BROWSER_URL || 'http://127.0.0.1:5197',
      isMobile: touch,
      hasTouch: touch,
      viewport: touch ? { width: 360, height: 800 } : { width: 1366, height: 768 },
    });
    p.setDefaultTimeout(5500);
    const calls = [],
      state = { versionOwner: 7, versions: [], items: 1 };
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const see = async (s) => p.getByText(s).first().waitFor();
    const count = (end) => calls.filter((x) => x.path.endsWith(end) && x.method === 'POST').length;
    await p.addInitScript(() => {
      if (!localStorage.getItem('quantlab-auth'))
        localStorage.setItem(
          'quantlab-auth',
          JSON.stringify({
            state: { accessToken: 'fixture', refreshToken: 'fixture', userId: 71, isAuthenticated: true },
            version: 0,
          }),
        );
    });
    await p.route('**/api/v1/**', async (r) => {
      const req = r.request(),
        path = new URL(req.url()).pathname.slice(7),
        method = req.method();
      const body = req.postDataJSON();
      calls.push({ path, method, body });
      let data = { items: [] };
      if (path === '/markets/calendar') data = { items: [{ trade_date: '2026-12-10', is_open: true }] };
      if (path === '/strategies/plan-support') data = { version: 2 };
      if (path === '/strategies' && method === 'POST') {
        state.strategy = { ...body };
        data = { strategy_id: 7 };
      }
      if (path === '/strategies/7/versions') {
        if (method === 'POST') {
          if (state.rejectVersion) return r.fulfill({ status: 500, json: { message: '超时' } });
          state.versions.unshift({ ...body, id: 12, strategy_id: 7, version_no: 'v1' });
          state.strategy = { ...state.strategy, current_version_id: 12 };
          data = { version_id: 12 };
        } else data = { items: state.versions };
      }
      if (path === '/dashboard/metrics')
        data = { active_strategies: 0, today_backtests: 0, community_creators: 0 };
      if (path === '/backtests') data = { items: state.jobs || [] };
      if (path === '/users/me') data = { user: { id: 71, username: 'fixture' } };
      if (path === '/strategies/7' && method === 'PUT') state.strategy = { ...state.strategy, ...body };
      if (path === '/strategies/7')
        data = { strategy: { id: 7, title: '测试策略', author_id: 71, ...state.strategy } };
      if (path === '/strategies/versions/12')
        data = {
          version: { id: 12, strategy_id: state.versionOwner, formula_text: 'C>O', formula_profile: tdx },
        };
      if (path === '/formulas/functions') data = { formula_profile: tdx, functions: [] };
      if (path === '/formulas/validate')
        data = { valid: !state.invalid, error: '错误表达式', formula_profile: tdx };
      if (path === '/formulas/screen') {
        if (state.fail) return r.fulfill({ status: 500, json: { message: '模拟失败' } });
        data = {
          plan_type: state.plan || 'FILTER',
          formula_hash: 'h',
          formula_profile: tdx,
          data_version: 'd',
          universe_size: 50,
          items: Array.from({ length: state.items }, (_, i) => ({
            stock_code: String(600000 + i),
            stock_name: '样本' + i,
          })),
        };
      }
      await r.fulfill({ json: { code: 0, data } });
    });
    try {
      await fn({ p, btn, see, count, calls, state });
    } finally {
      await p.context().close();
    }
  });
}
