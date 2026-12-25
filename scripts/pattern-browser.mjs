/* global requestAnimationFrame, window, document, MutationObserver */
// Run with the two loopback Go fixtures. Uses the real component, client,
// gateway and RPC, without requiring a logged-in browser or a production URL.
import { createServer } from 'vite';
import { meetsBudget } from './pattern-budget.mjs';
import { resolve } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
const codes =
  '600000,600004,600006,600007,600008,600009,600010,600011,600012,600015,600016,600017,600018,600019,600020,600021,600022,600023,600025,600026,600027,600028,600029,600030,600031,600032,600033,600035,600036,600037'.split(
    ',',
  );
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  resolve: { alias: { '@': resolve('src') } },
  esbuild: { jsx: 'automatic' },
  server: { host: '127.0.0.1', port: 56552, strictPort: true, proxy: { '/api': 'http://127.0.0.1:56551' } },
  plugins: [
    {
      name: 'pattern-fixture',
      resolveId(id) {
        if (id === '/bench.jsx') return resolve('bench.jsx');
      },
      load(id) {
        if (id === resolve('bench.jsx'))
          return `
      import {createRoot} from 'react-dom/client';
      import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
      import PatternScreen from './src/components/PatternScreen';
      const root = createRoot(document.querySelector('#root'));
      window.choose = code => root.render(<QueryClientProvider client={new QueryClient()}>
        <PatternScreen key={code} code={code} codes={['000001','000002','000333','000651','600519','601318','600036','600030','600900','688017']} />
      </QueryClientProvider>);
      window.choose('688017');`;
      },
      configureServer(s) {
        s.middlewares.use((req, res, next) => {
          if (req.url !== '/bench') return next();
          res.setHeader('content-type', 'text/html; charset=utf-8');
          res.end('<div id="root"></div><script type="module" src="/bench.jsx"></script>');
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
page.setDefaultTimeout(10000);
page.on('pageerror', (e) => console.error(e));
page.on('response', (r) => {
  if (!r.ok()) console.error(r.status(), r.url());
});
const samples = { preview: [], all: [], watchlist: [] };
try {
  await page.goto('http://127.0.0.1:56552/bench');
  await page.getByRole('button', { name: '形态选股' }).waitFor();
  for (const code of ['688017', ...codes]) {
    const row = await page.evaluate(async (code) => {
      const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      window.choose(code);
      await frame();
      async function timed(label, done) {
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
        if (!button || button.disabled) throw Error(label + ' unavailable');
        const start = performance.now();
        button.click();
        await new Promise((ok, fail) => {
          const timeout = setTimeout(() => {
            obs.disconnect();
            fail(Error(document.body.innerText.slice(0, 400)));
          }, 8000);
          const obs = new MutationObserver(() => {
            if (!done()) return;
            clearTimeout(timeout);
            obs.disconnect();
            ok();
          });
          obs.observe(document.body, { childList: true, subtree: true, characterData: true });
        });
        await frame();
        return Math.round(performance.now() - start);
      }
      const preview = await timed('形态选股', () => !!document.querySelector('[aria-label="起始交易日"]'));
      if (!document.body.innerText.includes('Daoshare 前复权')) throw Error('source');
      const all = await timed('开始匹配', () => /扫描 [5-9]\d{3} /.test(document.body.innerText));
      [...document.querySelectorAll('label')].find((el) => el.textContent === '自选股').click();
      await frame();
      const watchlist = await timed('开始匹配', () => /扫描 (9|10) /.test(document.body.innerText));
      return { preview, all, watchlist };
    }, code);
    console.log(JSON.stringify({ code, ...row }));
    if (code !== '688017') for (const mode of Object.keys(samples)) samples[mode].push(row[mode]);
  }
  // A legacy response has no factor_source. It must still render after retry.
  await page.route('**/pattern-bars?*', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.data.factor_source;
    json.data.source = 'legacy';
    await route.fulfill({ response, json });
  });
  await page.route(
    '**/pattern-bars?*',
    (route) => route.fulfill({ status: 503, json: { code: 50006, message: '批次未就绪' } }),
    { times: 1 },
  );
  await page.evaluate(() => window.choose('688017'));
  await page.getByRole('button', { name: '形态选股' }).click();
  await page.getByText('批次未就绪').waitFor();
  await page.getByRole('button', { name: /重.*试/ }).click();
  await page.getByText(/legacy · 候选截止/).waitFor();
  await page.getByRole('button', { name: '开始匹配' }).click();
  await page.getByText(/形态对比 ·/).waitFor();
  await page.getByText('收盘叠加').click();
  await page.getByLabel('起始交易日').selectOption('111');
  if (!(await page.getByRole('button', { name: '开始匹配' }).isDisabled())) throw Error('9 bars accepted');
  if (await page.getByText(/形态对比 ·/).count()) throw Error('stale result');
  console.log('retry, legacy fields, comparison and 9-bar rejection passed');
  for (const [mode, values] of Object.entries(samples)) {
    console.log(mode, 'P95', values.toSorted((a, b) => a - b)[28]);
    if (!meetsBudget(values, mode)) process.exitCode = 1;
  }
} finally {
  await browser.close();
  await server.close();
}
