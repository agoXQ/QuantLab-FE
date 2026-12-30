import { createPortal } from 'react-dom';
import { useChartContext } from './useChartContext';
import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import { Drawer, Grid, Modal } from 'antd';
import { ControlOutlined, DownOutlined, LayoutOutlined } from '@ant-design/icons';
import {
  anchoredSeries,
  calculateIndicator,
  contextGroups,
  externalSeries,
  chartDefinitions,
  paneKeys,
  readPanes,
  resizePanes,
  type IndicatorSeries,
} from '@/indicators/stockIndicators';
import type { KLineBar } from '@/types';
import type { Quote } from '@/api/marketDashboard';
import './chartWorkspace.css';

const names =
  'VOL MACD KDJ RSI WR ATR CCI OBV BIAS ROC 突破回看 量价节奏 趋势效率 波动收缩 均线纠缠度 回撤深度 市场温度 相对强弱 分单资金博弈 主动买卖强度 换手热度 板块资金共振 板块情绪 历史估值水位 筹码集中度 获利盘比例 融资资金动向 涨停封板质量 龙虎榜异动'.split(
    ' ',
  );
const hints = [
  '成交量，按当日涨跌着色',
  '指数平滑异同移动平均线，展示 DIF、DEA 和柱差',
  '随机指标，按区间位置平滑',
  '相对强弱指标，比较上涨及绝对变动',
  '威廉指标，14 日高点到收盘的相对距离',
  '平均真实波幅，14 日平滑',
  '顺势指标，14 日典型价格偏离均值的程度',
  '能量潮，从已加载首根起按涨跌累计成交量',
  '乖离率，收盘偏离 6、12、24 日均线的百分比',
  '变动率，12 日收盘变化百分比',
  '突破前 20 日最高价后，跟踪 5 日相对距离',
  '当日量除以前 20 日均量，按涨跌与放缩量着色',
  '10 日净变动占绝对变动之和的百分比',
  '10 日收益标准差在 120 日内的百分位',
  '5、10、20 日均线极差占收盘价的百分比',
  '与 60 日最高价相比的回撤率',
  '站上 MA5、20、60 的股票占比',
  '20 日涨幅减沪深300和历史申万一级行业涨幅',
  '按订单大小统计净额，不代表账户身份',
  '内外盘差占比（外盘减内盘）',
  '自由流通换手率的 120 日百分位',
  '个股、行业与全市场净流入率',
  '板块涨跌家数差占比',
  'PE、PB 的 120 日百分位',
  '估算成本 85 与 15 分位差除中位数',
  '供应商估算的获利筹码占比',
  '融资买入减偿还与余额',
  '首末封板、开板次数、封单与连板',
  '上榜原因及净额，分原因列示',
];
const groups = ['全部', '收藏', '经典', '趋势', '资金', '筹码', '市场', '事件'];
const category = [...Array(10).fill(2), 3, 3, 3, 3, 3, 3, 6, 6, 4, 4, 3, 4, 6, 6, 5, 5, 4, 7, 7];
function load(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function persist(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* in-memory only */
  }
}
export interface Pane {
  id: string;
  series: IndicatorSeries[];
}
import type { ContextRow } from '@/indicators/stockIndicators';
type Bar = KLineBar & {
  pre_close?: number | null;
  pct_chg?: number | null;
  raw_close?: number;
  first_date?: string;
  completion?: 'closed' | 'open' | 'unknown';
};
type QuoteView = { period: 'day' | 'week' | 'month'; adjusted: boolean; asOf?: string };
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, notation: 'compact' });
function fmt(v?: number | null, u = '') {
  return v == null || !Number.isFinite(v)
    ? '—'
    : (Math.abs(v) >= 10000 ? number.format(v) : v.toFixed(2)) + u;
}
function Board({
  view,
  tools,
  bar,
  quote,
  values,
  ratio,
  open,
  setOpen,
  training,
}: {
  view?: QuoteView;
  tools?: ReactNode;
  bar: Bar;
  quote?: Quote;
  values: ContextRow['values'];
  ratio?: number | null;
  open: boolean;
  setOpen: (v: boolean) => void;
  training: boolean;
}) {
  const b = bar.partial ? { ...bar, high: null, low: null, close: null, volume: null, amount: null } : bar;
  const periodBar = view && view.period !== 'day';
  const computed = periodBar || view?.adjusted;
  const prev = computed ? b.pre_close : b.pre_close ?? quote?.pre_close ?? values.pre_close;
  const change = view && b.pct_chg != null ? b.pct_chg :
    b.close != null && prev
      ? 100 * (b.close / prev - 1)
      : b.partial || b.pct_change == null
        ? null
        : b.pct_change * 100;
  const metrics = (items: [string, number | null | undefined, string?][]) => (
    <dl>
      {items.map(([k, v, u]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{fmt(v, u)}</dd>
        </div>
      ))}
    </dl>
  );
  const q = { ...quote, ...values };
  return (
    <div className="ql-board">
      <div className="ql-row">
        <strong>
          {periodBar && b.first_date !== b.trade_date && b.first_date + ' – '}
          {training ? '第 ' + b.bar_index + ' 根' : b.trade_date}{' '}
          <span className={change ? change > 0 ? 'is-up' : 'is-down' : undefined}>{fmt(b.close ?? b.open)} {fmt(change, '%')}</span>
        </strong>
        {periodBar && b.completion && b.completion !== 'closed' && (
          <span>截至{view.asOf ?? b.trade_date} · {b.completion === 'open' ? '未完结' : '完结待确认'}</span>
        )}
        {tools}
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '收起看板' : '展开看板'}
        </button>
      </div>
      {metrics([
        ['开盘', b.open],
        ['最高', b.high],
        ['最低', b.low],
        ['收盘', b.close],
        [periodBar ? '前收' : '昨收', prev],
        ['振幅', prev && b.high != null && b.low != null ? ((b.high - b.low) / prev) * 100 : null, '%'],
        ['成交量', b.volume, '股'],
        ['成交额', b.amount, '元'],
      ])}
      {open && periodBar && <small>交易明细、估值与资金动向仅日 K 可用</small>}
      {open && !periodBar && (
        <>
          <b>交易明细{view?.adjusted ? ' · 原始日频数据' : ''}</b>
          {metrics([
            ['换手率', q.turnover_rate, '%'],
            ['量比(20日)', ratio, '倍'],
            ['外盘', q.outer_volume, '股'],
            ['内盘', q.inner_volume, '股'],
          ])}
          <b>估值与市值</b>
          {metrics([
            ['总市值', q.market_cap, '元'],
            ['流通市值', q.float_market_cap, '元'],
            ['市盈率 TTM', q.pe_ttm],
            ['市净率', q.pb],
            ['市销率 TTM', q.ps_ttm],
            ['股息率', q.dv_ratio, '%'],
          ])}
          <b>资金动向</b>
          {metrics([
            ['超大单净额', values.elg, '元'],
            ['大单净额', values.lg, '元'],
            ['两档合计', values.elg != null && values.lg != null ? values.elg + values.lg : null, '元'],
            ['融资净买入', values.margin, '元'],
            ['净流入额', q.net_amount, '元'],
            ['净流入占比', q.net_amount_rate, '%'],
          ])}
          <small>— 表示数据缺失或当前阶段不可见</small>
        </>
      )}
    </div>
  );
}
export type PaneLayout = { panes: Pane[]; headers: ReactNode[] };
type WorkspaceProps = {
  quoteView?: QuoteView;
  menuHost?: HTMLDivElement | null;
  narrow?: boolean;
  shortcuts?: ReactNode;
  toolbar?: ReactNode;
  legend?: ReactNode;
  workspace?: boolean;
  code?: string;
  session?: string;
  version?: string;
  reloadHistory?: () => void;
  bars: Bar[];
  selected?: number;
  training?: boolean;
  quote?: Quote;
  children: (layout?: PaneLayout, legacy?: IndicatorSeries[]) => ReactNode;
};
export default function ChartWorkspace(props: WorkspaceProps) {
  if (load('ql.chart.legacy') === 1 || import.meta.env.VITE_CHART_SUBPANES === 'off') {
    const previous = load('quantlab-training-chart-indicators')?.secondary;
    const id = readPanes(null, previous ?? 'macd')[1];
    const closed = props.bars.flatMap((b) =>
      b.partial || b.high == null || b.low == null || b.close == null
        ? []
        : [{ ...b, high: b.high, low: b.low, close: b.close }],
    );
    return (
      <>
        {props.toolbar}
        {props.legend}
        {props.children(
          undefined,
          props.training && id ? calculateIndicator(chartDefinitions[id], closed) : [],
        )}
      </>
    );
  }
  return <MultiChart {...props} />;
}
function MultiChart({
  quoteView,
  menuHost,
  narrow,
  shortcuts,
  toolbar,
  legend,
  workspace,
  code,
  session,
  version,
  reloadHistory,
  bars,
  selected,
  training = false,
  quote,
  children,
}: WorkspaceProps) {
  const key = training ? 'ql.training.panes.v2' : 'ql.stock.panes.v2';
  const [ids, set] = useState(() =>
    readPanes(
      load(key),
      training ? (load('quantlab-training-chart-indicators')?.secondary ?? 'macd') : undefined,
    ),
  );
  const [stars, star] = useState<string[]>(() => {
    const v = load('ql.chart.stars');
    return Array.isArray(v) ? v.filter((x) => paneKeys.includes(x)) : [];
  });
  const [open, expand] = useState(false),
    [target, choose] = useState<number | null>(null),
    [filter, tag] = useState(0),
    [search, query] = useState('');
  const compact = workspace ? menuHost : null;
  const foldBoard = workspace && narrow && ids.length > 0;
  const [menu, setMenu] = useState<'board' | 'tools' | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const last = bars.at(-1);
  useEffect(() => {
    setMenu(null);
    if (compact) expand(false);
  }, [compact, narrow, last?.bar_index, last?.partial]);
  useEffect(() => {
    if (!compact || !menu) return;
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !compact.contains(event.target) &&
        !event.target.closest('.ant-select-dropdown')
      ) {
        setMenu(null);
        expand(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || compact.querySelector('.ant-select-open'))
        return;
      event.preventDefault();
      setMenu(null);
      expand(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [compact, menu]);
  const desktop = Grid.useBreakpoint().lg;
  useEffect(() => persist(key, ids), [key, ids]);
  useEffect(() => persist('ql.chart.stars', stars), [stars]);
  const closed = useMemo(
    () =>
      bars.flatMap((b) =>
        b.partial || b.high == null || b.low == null || b.close == null
          ? []
          : [{ ...b, high: b.high, low: b.low, close: b.close }],
      ),
    [bars],
  );
  const [start, setStart] = useState(closed[0]?.bar_index);
  const origin = closed.find((b) => b.bar_index === start) ?? closed[0];
  const firstIndex = origin?.bar_index;
  useEffect(() => {
    if (firstIndex != null) setStart(firstIndex);
  }, [firstIndex]);
  const current = bars.find((b) => b.bar_index === selected) ?? bars.at(-1);
  const idx = current?.partial
    ? closed.filter((b) => b.bar_index < current.bar_index).at(-1)?.bar_index
    : current?.bar_index;
  const daily = !quoteView || quoteView.period === 'day';
  const ratio = useMemo(
    () => (open && daily ? calculateIndicator(chartDefinitions.rhythm, closed)[0] : null),
    [open, daily, closed],
  );
  const [period, setPeriod] = useState(1);
  const { rows, failure, loading, loaded, reload } = useChartContext(
    bars,
    daily ? contextGroups(ids, open).join(',') : '',
    code,
    session,
    version,
    !!quoteView,
  );
  const row = current && !current.partial ? rows.get(current.bar_index) : undefined;
  const panes = useMemo(
    () =>
      ids.map((id) => {
        const def = chartDefinitions[id];
        if (def) return { id, series: anchoredSeries(id, closed, firstIndex) };
        // Keep the pane mounted while its daily series are unavailable.
        if (!daily) return { id, series: [{ label: id, kind: 'line' as const, color: 'transparent', values: new Map<number, number>() }] };
        const data = closed.map((b) => rows.get(b.bar_index) ?? { values: {} });
        return {
          id,
          series: calculateIndicator(
            { label: id, title: id, calculate: () => externalSeries(id, data, period) },
            closed,
          ),
        };
      }),
    [ids, closed, rows, period, firstIndex, daily],
  );
  function library(i: number) {
    setMenu(null);
    choose(i);
    tag(0);
    query('');
  }
  function update(v: string[]) {
    if (compact && v.length !== ids.length) {
      setMenu(null);
      expand(false);
      if (menu) trigger.current?.focus();
    }
    set(v);
    choose(null);
  }
  const explain = (i: number) =>
    Modal.info({
      title: names[i],
      content: (
        <>
          {hints[i]}
          {chartDefinitions[paneKeys[i]] && <p>{chartDefinitions[paneKeys[i]].title}</p>}
          <p>{i >= 16 ? '仅日 K' : daily ? '日 K' : '按当前周期计算'} · {i < 16 ? '行情序列' : i === 16 ? '市场宽度' : 'DaoShare 历史数据'}</p>
        </>
      ),
    });
  const emptyLabels = useMemo(
    () =>
      panes.map(({ id, series }) => {
        const noSeries =
          loaded &&
          !chartDefinitions[id] &&
          !series.some((s) => Array.from(s.values.values()).some((v) => v != null && Number.isFinite(v)));
        if (!noSeries) return null;
        const shortHistory =
          closed.length < 120 &&
          (id === 'turnover' || id === 'valuation') &&
          Array.from(rows.values()).some(({ values }) =>
            id === 'turnover' ? values.turnover != null : values.pe != null || values.pb != null,
          );
        return training ? '暂无可见数据' : shortHistory ? '历史不足' : '暂无数据';
      }),
    [panes, loaded, closed, rows, training],
  );
  const missingValue = (pane: (typeof panes)[number]) =>
    !failure && !loading && (daily || chartDefinitions[pane.id]) &&
    pane.series.some(s => idx == null || s.values.get(idx) == null);
  const missingNote = '— 历史不足、无事件或当前数据不可用';
  const headers = panes.map(({ id, series }, j) => {
    const i = paneKeys.indexOf(id);
    const eventReady = id === 'top' ? row?.top_ready : id === 'limit' && row?.limit_ready;
    return (
      <div className="ql-pane" data-indicator={id} key={id}>
        <button onClick={() => library(j)}>{names[i]} ▾</button>
        <button aria-label={names[i] + '说明'} onClick={() => explain(i)}>
          ⓘ
        </button>
        <div>
          {emptyLabels[j] && !eventReady && <span>{emptyLabels[j]}</span>}
          {!daily && !chartDefinitions[id] ? <span>仅日 K</span> : series.map((s) => (
            <span key={s.label} style={{ color: s.color }}>
              {s.label} {fmt(idx == null ? null : s.values.get(idx))}
            </span>
          ))}
          {quoteView && missingValue(panes[j]) && <span className="quote-pane-missing">{missingNote}</span>}
        </div>
        <button aria-label={'关闭 ' + names[i]} onClick={() => update(ids.filter((x) => x !== id))}>
          ×
        </button>
      </div>
    );
  });
  const controls = (
    <div className="ql-row ql-controls">
      {workspace && (
        <>
          <button
            aria-pressed={ids.includes('volume')}
            disabled={ids.length === 4 && !ids.includes('volume')}
            onClick={() =>
              update(ids.includes('volume') ? ids.filter((x) => x !== 'volume') : ['volume', ...ids])
            }
          >
            成交量
          </button>
        </>
      )}
      <span>副图</span>
      {[0, 1, 2, 3, 4].map((n) => (
        <button
          key={n}
          aria-label={n + ' 张副图'}
          aria-pressed={ids.length === n}
          onClick={() => update(resizePanes(ids, n))}
        >
          {n}
        </button>
      ))}
      <button className="ql-library-trigger" onClick={() => library(-1)}>指标库</button>
      <button onClick={() => update(['volume', 'macd', 'breadth'])}>三图示例</button>
    </div>
  );
  const board = current && (
    <Board
      view={quoteView}
      tools={quoteView ? controls : undefined}
      training={training}
      bar={current}
      quote={quote}
      values={row?.values ?? {}}
      ratio={current.partial ? null : ratio?.values.get(current.bar_index)}
      open={open}
      setOpen={expand}
    />
  );
  return (
    <>
      {!compact && toolbar}
      {!compact && legend}
      {!foldBoard && board}
      {compact
        ? createPortal(
            <>
              {legend}
              <div className="tw-compact">
                <div className="tw-shortcuts">{shortcuts}</div>
                {(['board', 'tools'] as const)
                  .filter((key) => key === 'tools' || foldBoard)
                  .map((key) => (
                    <button
                      key={key}
                      aria-expanded={menu === key}
                      onClick={(event) => {
                        trigger.current = event.currentTarget;
                        expand(false);
                        setMenu(menu === key ? null : key);
                      }}
                    >
                      {key === 'board' ? (
                        <>
                          <LayoutOutlined aria-hidden="true" className="tw-tool-icon" />
                          看板
                        </>
                      ) : (
                        <>
                          <ControlOutlined aria-hidden="true" className="tw-tool-icon" />
                          指标
                          <span className="tw-badge" aria-hidden="true">
                            {ids.length}
                          </span>
                          <DownOutlined
                            aria-hidden="true"
                            className="tw-menu-arrow"
                            rotate={menu === key ? 180 : 0}
                          />
                        </>
                      )}
                    </button>
                  ))}
                {menu && (
                  <div
                    className="tw-popover"
                    role="region"
                    aria-label={menu === 'board' ? '行情看板' : '指标设置'}
                  >
                    {menu === 'board' ? (
                      board
                    ) : (
                      <>
                        {toolbar}
                        {controls}
                        <a
                          className="tw-chart-credit"
                          href="https://www.tradingview.com/"
                          target="_blank"
                          rel="noreferrer"
                        >
                          图表由 TradingView Lightweight Charts™ 提供
                        </a>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>,
            compact,
          )
        : !quoteView && controls}
      {loading && <small role="status">附加行情加载中…</small>}
      {failure && (
        <div className="ql-row">
          <span role="alert">
            {failure === 'timeout'
              ? '查询超时，请重试'
              : failure === 'conflict'
                ? '附加行情版本已变化，请刷新行情'
                : failure === 'denied'
                  ? '无权查看附加行情'
                  : '附加行情加载失败'}
          </span>
          {failure === 'conflict' ? <button onClick={reloadHistory}>刷新行情</button>
            : failure !== 'denied' && <button onClick={reload}>重试</button>}
        </div>
      )}
      {ids.includes('obv') && (
        <small>OBV 起点 {training ? '第 ' + origin?.bar_index + ' 根' : origin?.trade_date}</small>
      )}
      {daily && ids.includes('flow') && (
        <div className="ql-row">
          分单累计
          {[1, 5, 20].map((n) => (
            <button key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>
              {n} 日
            </button>
          ))}
        </div>
      )}
      {/* Quote headers already carry the hint. A new row would shift all plots under the pointer. */}
      {!quoteView && panes.some(missingValue) && <div className="ql-note">{missingNote}</div>}
      {daily && ids.some((x) => !chartDefinitions[x]) && (
        <div className="ql-note">
          {training ? '训练仅显示有当时可见证据的数据。' : ''}
          {ids.includes('breadth') &&
            [5, 20, 60].map((n) => (
              <span key={n}>
                {' '}
                MA{n} {row?.values['above' + n] ?? '—'}/{row?.values['n' + n] ?? '—'}
              </span>
            ))}
          {ids.includes('turnover') && <span> 自由换手 {fmt(row?.values.turnover, '%')}</span>}
          {ids.includes('valuation') && (
            <span>
              {' '}
              PE {fmt(row?.values.pe)} PB {fmt(row?.values.pb)}
            </span>
          )}
          {ids.includes('sentiment') && (
            <span>
              {' '}
              上涨 {row?.values.up ?? '—'} / 下跌 {row?.values.down ?? '—'}
            </span>
          )}
          {ids.includes('chips') && (
            <span>
              {' '}
              成本区间 {fmt(row?.values.c15)} 至 {fmt(row?.values.c85)}
            </span>
          )}
          {ids.includes('limit') && row?.limit_ready && !row.events?.some((e) => e.kind === 'limit') && (
            <span> 当日无封板记录</span>
          )}
          {ids.includes('top') && row?.top_ready && !row.events?.some((e) => e.kind === 'top') && (
            <span> 当日未上榜</span>
          )}
          {row?.events
            ?.filter((e) => ids.includes(String(e.kind)))
            .map((e, i) => (
              <div key={i}>
                {e.kind === 'top'
                  ? '龙虎榜 · ' + e.reason + ' 净额 ' + fmt(Number(e.net_amount ?? NaN), '元')
                  : '封板 ' +
                    e.limit +
                    ' · 首封 ' +
                    (e.first_time ?? '—') +
                    ' 末封 ' +
                    (e.last_time ?? '—') +
                    ' 开板 ' +
                    (e.open_times ?? '—') +
                    ' 次 封单 ' +
                    fmt(Number(e.fd_amount ?? NaN), '元') +
                    ' 连板 ' +
                    (e.limit_times ?? '—')}
              </div>
            ))}
        </div>
      )}
      {children({ panes, headers })}
      <Drawer
        destroyOnHidden
        title={target != null && target >= 0 ? '替换副图 ' + (target + 1) : '指标库 · ' + ids.length + ' / 4'}
        placement={desktop ? 'right' : 'bottom'}
        size={desktop ? 358 : '78dvh'}
        open={target != null}
        onClose={() => choose(null)}
      >
        {quoteView && target === -1 && (
          <div className="ql-row quote-pane-options">
            副图数
            {[0, 1, 2, 3, 4].map(n => <button key={n} aria-label={'切换到 ' + n + ' 张副图'}
              aria-pressed={ids.length === n} onClick={() => update(resizePanes(ids, n))}>{n}</button>)}
            <button onClick={() => update(['volume', 'macd', 'breadth'])}>三图示例</button>
          </div>
        )}
        <div className="ql-lib">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              query(e.target.value);
              tag(0);
            }}
            placeholder="搜索指标名称或代码"
          />
          <div className="ql-row">
            {groups.map((g, i) => (
              <button key={g} aria-pressed={filter === i} onClick={() => tag(i)}>
                {g}
              </button>
            ))}
          </div>
          {ids.length === 4 && target === -1 && <small>已选满 4 张，点副图名称可替换。</small>}
          {filter === 1 && !stars.length && <p>点指标旁的星号添加收藏</p>}
          {paneKeys.map((id, i) => {
            const active = ids.indexOf(id),
              favorite = stars.includes(id),
              swap = target != null && target >= 0;
            if (
              (filter === 1 ? !favorite : filter !== 0 && filter !== category[i]) ||
              !(names[i] + hints[i]).toLowerCase().includes(search.trim().toLowerCase())
            )
              return null;
            const action = swap ? '替换' : active >= 0 ? '移除' : '添加';
            return (
              <div key={id} className="ql-row">
                <button
                  disabled={swap ? active >= 0 : active < 0 && ids.length >= 4}
                  aria-label={action + ' ' + names[i]}
                  onClick={() =>
                    update(
                      swap
                        ? ids.map((x, j) => (j === target ? id : x))
                        : active >= 0
                          ? ids.filter((x) => x !== id)
                          : [...ids, id],
                    )
                  }
                >
                  {active >= 0 ? active + 1 : '＋'} {names[i]}
                </button>
                <button onClick={() => explain(i)} aria-label={names[i] + '说明'}>
                  ⓘ
                </button>
                <button
                  aria-label={'收藏 ' + names[i]}
                  onClick={() => star(favorite ? stars.filter((x) => x !== id) : [...stars, id])}
                >
                  {favorite ? '★' : '☆'}
                </button>
              </div>
            );
          })}
        </div>
      </Drawer>
    </>
  );
}
