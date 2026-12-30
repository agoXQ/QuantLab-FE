import { useState, useEffect, lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { Button, Drawer } from 'antd';
import { type SectorQuote } from '@/api/marketDashboard';
import { membershipNote, benchmarks, overview, details, type Selection, type Metric, type Input } from '@/api/breadth';
import { ApiError } from '@/api/client';
import { useWatchlist } from '@/store/watchlist';
import { useTokenStore } from '@/store/auth';
import { validDay } from '@/hooks/stockSeries';
import { marketOrigin, stockQuotePath } from '@/utils/stocks';
import './marketBreadth.css';

const Trend = lazy(() => import('./BreadthTrend'));
const titles = { above: '站上', high: '新高', low: '新低' };
type View = { pool: string; lines: number[]; benchmark: string; selection?: Selection };
const initial: View = { pool: 'all', lines: [20, 60], benchmark: '000001.SH' };
// Keep only navigation settings in memory. No private stock codes or rows in history.
let resume: { date: string; identity: string; view: View; scroll: number } | undefined;

export default function MarketBreadth({ date, sectors }: { date: string; sectors: SectorQuote[] }) {
  const identity = useTokenStore((s) => (s.isAuthenticated ? String(s.userId) : 'guest'));
  return <Panel key={identity} date={date} sectors={sectors} identity={identity} />;
}
function Panel({ date, sectors, identity }: { date: string; sectors: SectorQuote[]; identity: string }) {
  const location = useLocation();
  const explicit = new URLSearchParams(location.search).get('date');
  const [saved] = useState(() =>
    resume?.date === date && resume.identity === identity ? resume : undefined,
  );
  const [view, set] = useState<View>(saved?.view ?? initial);
  const { pool, lines, benchmark, selection } = view;
  const watch = useWatchlist(date);
  const watching = pool === 'watchlist';
  const codes = watch.items.map((x) => x.stock_code.split('.')[0]).sort();
  const [scope, code] = pool.split(':');
  const input: Input = { date, scope, code, guest_codes: watching && !watch.signedIn ? codes : undefined };
  const key = ['market-breadth', date, pool, identity, watching ? codes : []];
  const ready = !watching || (!watch.loading && !watch.error && codes.length > 0);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => overview(input, signal),
    enabled: ready,
    retry: false,
    gcTime: 0,
  });
  const data = ready && !query.isError ? query.data : undefined;
  useEffect(() => {
    resume = undefined;
    if (saved) window.scrollTo(0, saved.scroll);
  }, [saved]);
  const change = (next: Partial<View>) => set((v) => ({ ...v, ...next }));
  function show(metric: Metric, period: number, value?: number | null) {
    if (value == null || !data) return '—';
    return (
      <button
        type="button"
        aria-label={(metric === 'above' ? '站上 MA' + period : period + '日' + titles[metric]) + '明细'}
        onClick={() => change({ selection: { period, metric, snapshot: data.snapshot, page: 1 } })}
      >
        {value}
      </button>
    );
  }
  return (
    <section className="market-panel ma-panel">
      <header>
        <h2>市场宽度</h2>
        <div className="ma-tools">
          <span className="market-muted">{data?.date ?? date} 收盘</span>
          <select
            aria-label="宽度范围"
            value={pool}
            onChange={(e) => {
              const next = e.target.value;
              change({
                pool: next,
                benchmark: next.startsWith('index:') ? next.slice(6) : '000001.SH',
                selection: undefined,
              });
            }}
          >
            <option value="all">全部 A 股</option>
            {Object.entries(benchmarks)
              .slice(1)
              .map(([k, v]) => (
                <option key={k} value={'index:' + k}>
                  {v}
                </option>
              ))}
            <optgroup label="行业板块">
              {sectors
                .filter((x) => x.category === '行业板块')
                .map((x) => (
                  <option key={x.code} value={'industry:' + x.code}>
                    {x.name}
                  </option>
                ))}
            </optgroup>
            <option value="watchlist">我的自选</option>
          </select>
        </div>
      </header>
      {watching && <p className="market-muted">按当前自选回看，含加入前行情</p>}
      {!ready ? (
        watch.error ? (
          <Button onClick={() => watch.refresh()}>重试读取自选</Button>
        ) : watch.loading ? (
          '读取自选中…'
        ) : (
          <Link to={validDay(explicit) ? `/markets/stocks?date=${explicit}` : '/markets/stocks'} state={marketOrigin(location.pathname, location.search, location.state)}>请先添加自选股</Link>
        )
      ) : query.isError ? (
        <Button onClick={() => query.refetch()}>市场宽度加载失败，重试</Button>
      ) : !data ? (
        '正在加载市场宽度…'
      ) : (
        <>
          {membershipNote(data.date, data.membership_date) && (
            <p className="market-muted">{membershipNote(data.date, data.membership_date)}</p>
          )}
          {data.reason && <p role="status">{data.reason}</p>}
          {data.summary.length > 0 && (
            <>
              <div className="ma-tables">
                <table>
                  <caption>站上均线比例</caption>
                  <thead>
                    <tr>
                      <th>均线</th>
                      <th>站上 / 有效</th>
                      <th>占比</th>
                      <th>较前日 (pp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.summary.map((r) => (
                      <tr key={r.period}>
                        <th>MA{r.period}</th>
                        <td>
                          {show('above', r.period, r.above)} / {r.eligible}
                        </td>
                        <td>
                          <span className="ma-ratio" style={{ backgroundSize: (r.pct ?? 0) + '% 3px' }}>
                            {r.pct == null ? '—' : r.pct.toFixed(1) + '%'}
                          </span>
                        </td>
                        <td
                          className={
                            r.delta_pp == null ? '' : r.delta_pp > 0 ? 'up' : r.delta_pp < 0 ? 'down' : ''
                          }
                        >
                          {r.delta_pp == null ? '—' : (r.delta_pp > 0 ? '+' : '') + r.delta_pp.toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <table>
                  <caption>收盘新高与新低</caption>
                  <thead>
                    <tr>
                      <th>周期</th>
                      <th>新高</th>
                      <th>新低</th>
                      <th>有效</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.summary
                      .filter((r) => r.period > 5)
                      .map((r) => (
                        <tr key={r.period}>
                          <th>{r.period} 日</th>
                          <td className="up">{show('high', r.period, r.high)}</td>
                          <td className="down">{show('low', r.period, r.low)}</td>
                          <td>{r.eligible}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>统计口径与排除家数</summary>
                <p>
                  沪深京 A 股含
                  ST，等权。按截至当天的前复权收盘价计算。站上须高于均线，新高或新低须严格突破此前 N−1
                  根日线收盘极值。pp 表示百分点。
                </p>
                {data.summary.map(({ period, excluded: e }) => (
                  <div key={period}>
                    {period} 日排除 {e.halt + e.short + e.gap + e.factor} 只 · 停牌 {e.halt}，历史不足{' '}
                    {e.short}，缺行情 {e.gap}，缺复权 {e.factor}
                  </div>
                ))}
              </details>
            </>
          )}
          <Suspense fallback="加载趋势图…">
            <Trend
              report={data}
              lines={lines}
              benchmark={benchmark}
              onLines={(lines) => change({ lines })}
              onBenchmark={(benchmark) => change({ benchmark })}
            />
          </Suspense>
          {selection && selection.snapshot === data.snapshot && (
            <Detail
              input={{ ...input, date: data.date }}
              selection={selection}
              update={(selection) => change({ selection })}
              refresh={() => {
                change({ selection: undefined });
                void query.refetch();
              }}
              save={() => {
                resume = { date, identity, view, scroll: window.scrollY };
              }}
            />
          )}
          {selection && selection.snapshot !== data.snapshot && (
            <Button onClick={() => change({ selection: undefined })}>统计已更新，请重新选择明细</Button>
          )}
        </>
      )}
    </section>
  );
}
function Detail({
  input,
  selection,
  update,
  refresh,
  save,
}: {
  input: Input;
  selection: Selection;
  update: (s?: Selection) => void;
  refresh: () => void;
  save: () => void;
}) {
  const { pathname, search } = useLocation();
  const { metric, period, page } = selection;
  const query = useQuery({
    queryKey: ['breadth-details', selection],
    queryFn: ({ signal }) => details(input, selection, signal),
    retry: false,
    gcTime: 0,
  });
  const d = query.data;
  const note = membershipNote(input.date, d?.membership_date);
  return (
    <Drawer
      open
      title={(metric === 'above' ? '站上 MA' + period : period + '日' + titles[metric]) + ' · ' + input.date}
      onClose={() => update()}
    >
      {note && <p className="market-muted">{note}</p>}
      {query.error instanceof ApiError && query.error.status === 409 ? (
        <Button onClick={refresh}>统计已更新，刷新概览</Button>
      ) : query.isError ? (
        <Button onClick={() => query.refetch()}>重试读取明细</Button>
      ) : !d ? (
        '加载中…'
      ) : d.total === 0 ? (
        '暂无命中股票'
      ) : (
        <>
          <div className="ma-detail">
            <strong>股票</strong>
            <strong>收盘</strong>
            <strong>{metric === 'above' ? '均线' : '此前极值'}</strong>
          </div>
          {d.items.map((r) => (
            <div className="ma-detail" key={r.code}>
              <Link
                onClick={save}
                to={stockQuotePath(r.code.split('.')[0], input.date)}
                state={{ stockQuoteReturn: pathname + search }}
              >
                {r.name}
                <br />
                <small>{r.code}</small>
              </Link>
              <span>{r.close}</span>
              <span>{r.reference}</span>
            </div>
          ))}
          <div className="ma-tools">
            <Button disabled={page <= 1} onClick={() => update({ ...selection, page: page - 1 })}>
              上一页
            </Button>
            <span>
              第 {page} 页 · 共 {d.total} 只
            </span>
            <Button
              disabled={page * d.page_size >= d.total}
              onClick={() => update({ ...selection, page: page + 1 })}
            >
              下一页
            </Button>
          </div>
        </>
      )}
    </Drawer>
  );
}
