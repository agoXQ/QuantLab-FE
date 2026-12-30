import { FilterNote } from '../FilterNote';
import { useState, useEffect, useRef } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Alert, Button, Card, Empty, Modal, Space, Spin, Tabs, Tag } from 'antd';
import { LockOutlined, PlusOutlined } from '@ant-design/icons';
import { useTokenStore } from '@/store/auth';
import { strategyApi } from '@/api/strategy';
import { ApiError } from '@/api/client';
import {
  send,
  token,
  useData,
  useHistory,
  type Account,
  type Day,
  type Entry,
  type Order,
  type Page,
  type Season,
  type Preview,
} from './api';
import './forward.css';
const money = (x: unknown) =>
  x == null ? '—' : Number(x).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sign = (x: unknown) => (Number(x) > 0 ? '+' : '');
const pct = (x: unknown) => (x == null ? '—' : (Number(x) * 100).toFixed(2) + '%');
const cnTime = (s?: string) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
const status: Record<string, string> = {
  active: '运行中',
  scheduled: '已预约',
  stopped: '已停止',
  withdrawn: '已退赛',
  finished: '已结束',
  PENDING: '待执行',
  FILLED: '已成交',
  REJECTED: '未成交',
  CANCELED: '已取消',
};
const why: Record<string, string> = {
  entry: '满足建仓条件',
  exit: '命中卖出规则',
  add: '满足加仓条件',
  trim: '减仓',
  halted: '停牌',
  limit_up: '涨停',
  limit_down: '跌停',
  budget_gap: '资金不足',
  liquidate: '触发清仓',
  rotate_out: '调仓卖出',
};
const explain = (s: string) => why[s] || s || '策略信号';
const signed = (v: string, percent = false) => (
  <span className={Number(v) > 0 ? 'fw-up' : Number(v) < 0 ? 'fw-down' : ''}>
    {sign(v)}
    {percent ? pct(v) : money(v)}
  </span>
);
function Issue({ error }: { error: Error | null }) {
  return error ? (
    <Alert
      type="error"
      showIcon
      title={error instanceof ApiError && error.status === 404 ? '无权查看或记录不存在' : error.message}
    />
  ) : null;
}
function Curve({ rows }: { rows: Day[] }) {
  const host = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState(0);
  useEffect(() => {
    let gone = false,
      release = () => {};
    if (rows.length)
      void import('echarts').then((ec) => {
        if (gone || !host.current) return;
        const chart = ec.init(host.current, 'dark');
        const points = rows.slice(-range);
        chart.setOption({
          backgroundColor: 'transparent',
          grid: { left: 52, right: 20, bottom: 32, top: 38 },
          tooltip: { trigger: 'axis', valueFormatter: (v: number) => Number(v).toFixed(2) + '%' },
          legend: { left: 8, textStyle: { color: '#95a4b6' } },
          xAxis: {
            type: 'category',
            data: points.map((x) => x.date),
            boundaryGap: false,
            axisLabel: { formatter: (v: string) => v.slice(5) },
          },
          yAxis: {
            type: 'value',
            axisLabel: { formatter: '{value}%' },
            splitLine: { lineStyle: { color: '#2a313c', type: 'dashed' } },
          },
          series: [
            {
              name: '策略',
              type: 'line',
              symbol: points.length === 1 ? 'circle' : 'none',
              color: '#16c784',
              areaStyle: {
                color: new ec.graphic.LinearGradient(0, 0, 0, 1, [
                  { offset: 0, color: '#16c78444' },
                  { offset: 1, color: '#16c78400' },
                ]),
              },
              data: points.map((x) => (Number(x.nav) - 1) * 100),
            },
            ...(points.some((x) => x.benchmark_nav)
              ? [
                  {
                    name: '沪深300',
                    type: 'line',
                    symbol: 'none',
                    color: '#95a4b6',
                    lineStyle: { type: 'dashed' },
                    data: points.map((x) => (x.benchmark_nav ? (Number(x.benchmark_nav) - 1) * 100 : null)),
                  },
                ]
              : []),
          ],
        });
        const ob = new ResizeObserver(() => chart.resize());
        ob.observe(host.current);
        release = () => {
          ob.disconnect();
          chart.dispose();
        };
      });
    return () => {
      gone = true;
      release();
    };
  }, [rows, range]);
  return (
    <>
      <div className="fw-line">
        <strong>累计收益走势</strong>
        <Space size={2}>
          {[0, 22, 5].map((r, i) => (
            <Button size="small" key={r} type={range === r ? 'primary' : 'text'} onClick={() => setRange(r)}>
              {['全部', '近一月', '近一周'][i]}
            </Button>
          ))}
        </Space>
      </div>
      {rows.length ? <div ref={host} style={{ height: 231 }} /> : <Empty description="等待首次收盘结算" />}
    </>
  );
}
function Create() {
  const owner = useTokenStore((s) => s.userId);
  return <CreateForm key={owner} />;
}
function CreateForm() {
  const [params] = useSearchParams(),
    go = useNavigate();
  const owner = useTokenStore((s) => s.userId);
  const initial = params.get('strategy') || '';
  const [strategy, setStrategy] = useState(/^[1-9]\d*$/.test(initial) ? initial : ''),
    [version, setVersion] = useState(params.get('version') || '');
  const [contest, setContest] = useState(params.has('season')),
    [season, setSeason] = useState(params.get('season') || '');
  const [date, setDate] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })),
    [capital, setCapital] = useState('1000000');
  const [nickname, setNick] = useState(''),
    [title, setTitle] = useState(''),
    [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<Preview>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const key = useRef('');
  const qc = useQueryClient();
  const generation = useRef(0);
  const strategies = useInfiniteQuery({
    queryKey: ['forward', owner, 'picker', 'list'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => strategyApi.forwardList(owner!, pageParam, signal),
    getNextPageParam: (page) => page.next,
    enabled: !!owner, retry: false, gcTime: 0, refetchOnMount: 'always',
  });
  const versions = useQuery({
    queryKey: ['forward', owner, 'picker', 'versions', strategy],
    queryFn: ({ signal }) => strategyApi.forwardVersions(strategy, signal),
    enabled: !!owner && !!strategy, retry: false, gcTime: 0, refetchOnMount: 'always',
  });
  const options = strategies.data?.pages.flatMap(p => p.items) ?? [];
  const loading = strategies.isFetching || versions.isFetching;
  const valid = versions.data?.items.some(v => String(v.id) === version && v.can_execute_strategy !== false);
  const unavailable = versions.error instanceof ApiError && [403,404].includes(versions.error.status);
  function clearStrategy() {
    generation.current++;
    setStrategy(''); setVersion(''); setPreview(undefined);
    setError('策略已删除或不可用，请重新选择');
    void qc.invalidateQueries({ queryKey: ['forward', owner, 'picker', 'list'] });
  }
  useEffect(() => {
    if (strategy && unavailable) clearStrategy();
    else if (version && versions.isSuccess && !loading && !valid) {
      setVersion(''); setPreview(undefined); setError('版本不可用，请重新选择版本');
    }
  }, [strategy, unavailable, version, versions.isSuccess, loading, valid]);
  useEffect(() => {
    const removed = (e: StorageEvent) => {
      if (e.key !== 'forward-removed-' + owner) return;
      if (e.newValue === strategy) clearStrategy();
      else void qc.invalidateQueries({ queryKey: ['forward', owner, 'picker', 'list'] });
    };
    window.addEventListener('storage', removed);
    return () => window.removeEventListener('storage', removed);
  }, [owner, strategy, qc]);
  const seasons = useData<Page<Season>>('seasons', contest);
  const chosen = seasons.data?.items.find((s) => s.season_id === season && s.status === 'scheduled');
  async function submit() {
    if (!valid || loading || strategies.isError || versions.isError || busy) return;
    const attempt = generation.current;
    setBusy(true);
    setError('');
    const body = {
      strategy_id: strategy,
      version_id: version,
      ...(contest
        ? {
            mode: 'contest',
            season_id: season,
            nickname: nickname.trim(),
            display_name: title.trim(),
            public_consent: consent,
          }
        : { mode: 'private', start_date: date, capital }),
    };
    try {
      if (!preview) {
        const result = await send<Preview>('preview', body);
        if (generation.current !== attempt) return;
        key.current = token();
        setPreview(result);
      } else {
        const a = await send<Account>('accounts', { ...body, digest: preview.digest }, key.current);
        if (generation.current !== attempt) return;
        go('/forward?id=' + a.account_id, { replace: true });
      }
    } catch (e) {
      if (attempt !== generation.current) return;
      if (e instanceof ApiError) {
        if (e.code === 46011) { clearStrategy(); return; }
        if (e.code === 46003) { setVersion(''); void versions.refetch(); }
        if (e.code === 46006 && contest) { setSeason(''); void seasons.refetch(); }
        if (e.status === 409 || e.status === 400) setPreview(undefined);
        if (e.code === 46001 || e.code === 46002) {
          const input = e.code === 46001 ? 'date' : 'number';
          requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`.fw-create input[type="${input}"]`)?.focus());
        }
        setError(e.message + (e.requestId && e.code < 46001 ? '（请求号 ' + e.requestId + '）' : ''));
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="开启模拟盘" className="fw-create" extra={<Link to="/forward">取消</Link>}>
      <Issue error={strategies.error || versions.error || seasons.error} />
      {(strategies.isError || versions.isError) && <Button onClick={() => {
        void strategies.refetch();
        if (strategy) void versions.refetch();
      }}>重新加载策略</Button>}
      {loading && <Spin />}
      {strategies.isSuccess && !loading && !options.length && !strategies.hasNextPage && !strategy &&
        <Link to="/strategies/new?blank=new">暂无可用策略，创建策略</Link>}
      {strategies.hasNextPage && <Button disabled={loading} onClick={() => void strategies.fetchNextPage()}>加载更多策略</Button>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onChange={() => {
          setPreview(undefined);
          setError('');
        }}
      >
        <fieldset disabled={busy || loading || strategies.isError || versions.isError}>
          <Space>
            <Button
              type={!contest ? 'primary' : 'default'}
              onClick={() => {
                setContest(false);
                setPreview(undefined);
                setConsent(false);
              }}
            >
              私密跟踪
            </Button>
            <Button
              type={contest ? 'primary' : 'default'}
              onClick={() => {
                setContest(true);
                setPreview(undefined);
              }}
            >
              公开参赛
            </Button>
          </Space>
          <label>
            我的策略
            <select
              required
              value={strategy}
              onChange={(e) => {
                setStrategy(e.target.value);
                setVersion('');
              }}
            >
              <option value="">选择策略</option>
              {!loading && !strategies.isError && versions.isSuccess && !options.some(x => String(x.id) === strategy) &&
                <option value={strategy}>{versions.data.title}</option>}
              {!loading && !strategies.isError && options.map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            策略版本
            <select required value={version} onChange={(e) => setVersion(e.target.value)}>
              <option value="">选择锁定版本</option>
              {versions.data?.items.map((v) => (
                <option key={v.id} value={v.id} disabled={v.can_execute_strategy === false}>
                  {v.version_no}
                </option>
              ))}
            </select>
          </label>
          {contest ? (
            <>
              <label>
                赛季
                <select value={season} required onChange={(e) => setSeason(e.target.value)}>
                  <option value="">选择可报名赛季</option>
                  {seasons.data?.items
                    .filter((s) => s.status === 'scheduled')
                    .map((s) => (
                      <option key={s.season_id} value={s.season_id}>
                        {s.title}
                      </option>
                    ))}
                </select>
              </label>
              {chosen && (
                <div>
                  {chosen.start_date} 至 {chosen.end_date} · ¥{money(chosen.capital)}
                  <br />
                  {chosen.rules}
                </div>
              )}
              <label>
                参赛昵称
                <input required maxLength={24} value={nickname} onChange={(e) => setNick(e.target.value)} />
              </label>
              <label>
                公开展示名
                <input required maxLength={24} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="fw-consent">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                同意公开昵称、展示名和已结算成绩
              </label>
            </>
          ) : (
            <div className="fw-fields">
              <label>
                开始日期
                <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label>
                初始资金（元）
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={capital}
                  onChange={(e) => setCapital(e.target.value)}
                />
              </label>
            </div>
          )}
          <div className="fw-note">
            <LockOutlined /> 确认后锁定版本，后续修改不影响本次运行。
            <br />
            每日盘后补数完成后结算并生成计划。下一交易日盘后按当日开盘价模拟成交。{!contest && '仅自己可见。'}
          </div>
          {preview && (
            <div>
              版本 {preview.version_no} · 首次收盘 {cnTime(preview.first_close)}
              <br />
              最早模拟成交 {cnTime(preview.earliest_open)}
              <div>{preview.rules}</div>
              <div><FilterNote mode={preview.filter_mode} start={preview.filter_start} /></div>
            </div>
          )}
          {error && <Alert type="error" title={error} />}
          <Button
            htmlType="submit"
            type="primary"
            loading={busy}
            disabled={!valid || (contest && (!chosen || !consent))}
          >
            {preview ? (contest ? '锁定版本并报名' : '锁定版本并开启') : '预览规则'}
          </Button>
        </fieldset>
      </form>
    </Card>
  );
}
function Grid({ heads, rows }: { heads: string[]; rows: React.ReactNode[][] }) {
  return rows.length ? (
    <div className="fw-scroll">
      <table>
        <thead>
          <tr>
            {heads.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((x, j) => (
                <td key={j}>{x}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无记录" />
  );
}
const newLink = (
  <Link className="fw-link" to="/forward/new">
    <PlusOutlined /> 开启模拟盘
  </Link>
);
function Accounts() {
  const [params, set] = useSearchParams();
  const list = useData<Page<Account>>('accounts', true, true);
  const id = params.get('id') || list.data?.items[0]?.account_id;
  if (id && !/^[1-9]\d*$/.test(id)) return <Alert type="error" title="无效账户" />;
  if (!id)
    return (
      <Card>
        <div className="fw-line">
          <strong>我的模拟盘</strong>
          {newLink}
        </div>
        {list.isPending ? (
          <Spin />
        ) : list.error ? (
          <Issue error={list.error} />
        ) : (
          <Empty description="尚未开启模拟盘" />
        )}
      </Card>
    );
  return (
    <>
      <div className="fw-line">
        <select aria-label="切换模拟盘" value={id} onChange={(e) => set({ id: e.target.value })}>
          {list.data?.items.map((a) => (
            <option key={a.account_id} value={a.account_id}>
              #{a.account_id} {a.title} · {a.version_no} · {a.mode === 'contest' ? '参赛' : '私密'}
            </option>
          ))}
        </select>
        {newLink}
      </div>
      <Detail key={id} id={id} />
    </>
  );
}
function Detail({ id }: { id: string }) {
  const base = 'accounts/' + encodeURIComponent(id);
  const account = useData<Account>(base, /^[1-9]\d*$/.test(id), true);
  const a = account.data;
  const running = a?.status === 'active' || a?.status === 'scheduled';
  const orders = useHistory<Order>(base + '/orders', running),
    history = useHistory<Day>(base + '/daily', running);
  const qc = useQueryClient(),
    [confirm, set] = useState(false),
    [error, fail] = useState(''),
    [saving, save] = useState(false);
  const request = useRef(token());
  if (!a) return account.error ? <Issue error={account.error} /> : <Spin />;
  const contest = a.mode === 'contest';
  const items = orders.data?.pages.flatMap((p) => p.items) ?? [],
    plans = items.filter((o) => o.status === 'PENDING'),
    past = items.filter((o) => o.status !== 'PENDING');
  const days = history.data?.pages.flatMap((p) => p.items) ?? [];
  const stop = async () => {
    save(true);
    try {
      await send(base + '/stop', {}, request.current);
      await qc.invalidateQueries({ queryKey: ['forward'] });
      set(false);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      save(false);
    }
  };
  const baseNav = days[0]?.benchmark_nav;
  const stats = [
    ['总资产（元）', money(a.equity)],
    ['累计收益率', signed(a.return_rate, true)],
    ['今日盈亏（元）', signed(a.daily_pnl)],
    ['超额收益（收盘）', baseNav ? signed(String(Number(days[0].nav) - Number(baseNav)), true) : '—'],
    ['最大回撤', <span className="fw-risk">{pct(a.max_drawdown)}</span>],
  ];
  return (
    <>
      <div className="fw-line">
        <div>
          <Space wrap>
            <strong className="fw-name">{a.title}</strong>
            <Tag icon={<LockOutlined />}>{a.version_no} 已锁定</Tag>
            <Tag color={running ? 'green' : 'default'}>{status[a.status]}</Tag>
          </Space>
          <div className="fw-muted">
            {contest ? '公开参赛' : '仅自己可见'} · 首次收盘 {cnTime(a.first_close)} ·{' '}
            最近结算 {cnTime(a.as_of)}
          </div>
        </div>
        {running && <Button onClick={() => set(true)}>{contest ? '退出比赛' : '停止跟踪'}</Button>}
      </div>
      <Issue error={account.error || history.error || orders.error} />
      {a.last_outcome === 'skipped' && <Alert type="warning" title="错过开盘执行时间，本轮已跳过，未补单" />}
      <p className="fw-muted"><FilterNote mode={a.filter_mode} start={a.filter_start} /></p>
      {(a.stale || a.blocked_reason) && (
        <Alert type="warning" title={a.blocked_reason || '等待补数，保留最近结算结果'} />
      )}
      <div className="fw-stats">
        {stats.map(([k, v]) => (
          <div key={String(k)}>
            <div className="fw-muted">{k}</div>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="fw-split">
        <Card>
          <Curve rows={[...days].reverse()} />
          {history.hasNextPage && <Button onClick={() => history.fetchNextPage()}>加载更早净值</Button>}
        </Card>
        <Card>
          <div className="fw-line">
            <strong>下一交易日计划</strong>
            <Tag color="green">待执行 {plans.length}</Tag>
          </div>
          {orders.error ? (
            <Button onClick={() => orders.refetch()}>重试加载计划</Button>
          ) : orders.isPending ? (
            <Spin />
          ) : plans.length ? (
            <>
              <div className="fw-muted">{cnTime(plans[0].planned_at)} 按开盘价模拟，盘后补数完成后入账</div>
              {plans.map((o) => (
                <div className="fw-order" key={o.code}>
                  <div className="fw-line">
                    <span>
                      <Tag color={o.side === 'BUY' ? 'green' : 'red'}>
                        {o.side === 'BUY'
                          ? a.positions.some((p) => p.code === o.code)
                            ? '加仓'
                            : '买入'
                          : '卖出'}
                      </Tag>
                      {o.code}
                    </span>
                    {o.qty} 股
                  </div>
                  <div className="fw-muted">{explain(o.reason)}</div>
                </div>
              ))}
            </>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                !running
                  ? '已结束跟踪'
                  : a.blocked_reason
                    ? '等待数据恢复'
                    : a.checked_at
                      ? '本次无待执行计划'
                      : '等待首次盘后结算'
              }
            />
          )}
          {a.checked_at && <div className="fw-muted">上次处理 {cnTime(a.checked_at)}</div>}
        </Card>
      </div>
      <Card>
        <div className="fw-muted">
          仓位 {Number(a.equity) > 0 ? pct(1 - Number(a.cash) / Number(a.equity)) : '—'} · 可用资金 ¥
          {money(a.cash)}
        </div>
        <Tabs
          items={[
            {
              key: 'positions',
              label: '当前持仓 ' + a.positions.length,
              children: (
                <Grid
                  heads={['标的', '持仓股数', '成本价', '最新价', '市值', '浮动盈亏', '收益率']}
                  rows={a.positions.map((p) => [
                    p.halted ? p.code + '（停牌）' : p.code,
                    p.qty,
                    money(p.cost),
                    money(p.price),
                    money(p.value),
                    signed(p.pnl),
                    Number(p.cost) ? signed(String(Number(p.price) / Number(p.cost) - 1), true) : '—',
                  ])}
                />
              ),
            },
            {
              key: 'orders',
              label: '成交记录',
              children: (
                <>
                  <Grid
                    heads={['模拟成交时间', '入账时间', '标的', '方向', '状态', '数量', '成交价', '费用', '原因']}
                    rows={past.map((o) => [
                      cnTime(o.fills[0]?.filled_at),
                      cnTime(o.fills[0]?.booked_at),
                      o.code,
                      o.side === 'BUY' ? '买入' : '卖出',
                      status[o.status],
                      o.fills[0]?.qty ?? 0,
                      o.fills[0]?.price || '—',
                      money(o.fills[0]?.fee),
                      explain(o.reason),
                    ])}
                  />
                  {orders.hasNextPage && <Button onClick={() => orders.fetchNextPage()}>更多订单</Button>}
                </>
              ),
            },
            {
              key: 'daily',
              label: '每日结算',
              children: (
                <Grid
                  heads={['日期', '总资产', '当日盈亏', '净值', '累计收益']}
                  rows={days.map((d) => [
                    d.date,
                    money(d.equity),
                    signed(d.daily_pnl),
                    Number(d.nav).toFixed(4),
                    signed(d.return_rate, true),
                  ])}
                />
              ),
            },
          ]}
        />
      </Card>
      <Modal
        open={confirm}
        onCancel={() => set(false)}
        confirmLoading={saving}
        title={contest ? '确认退出比赛？' : '停止跟踪？'}
        onOk={stop}
        okText={contest ? '确认退赛' : '确认停止'}
        cancelText="取消"
      >
        待执行计划将取消，持仓与估值冻结。{contest && '已有成绩保留公开，退出排名后本期不能重入。'}
        {error && <Alert type="error" title={error} />}
      </Modal>
    </>
  );
}
function Arena() {
  const seasons = useData<Page<Season>>('seasons', true, true);
  const [id, choose] = useState(''),
    [entry, view] = useState('');
  const list = seasons.data?.items ?? [];
  const season = list.find((s) => s.season_id === id) ?? list.find((s) => s.status === 'active') ?? list[0];
  const next = list.find((s) => s.status === 'scheduled');
  const base = 'seasons/' + season?.season_id;
  const board = useData<{ date: string; waiting: boolean; items: Entry[] }>(base + '/board', !!season, true);
  const detail = useData<Entry>(base + '/entries/' + entry, !!entry && !!season);
  return (
    <>
      <div className="fw-line">
        <strong className="fw-name">策略竞技场</strong>
        {next && (
          <Link to={'/forward/new?season=' + next.season_id}>
            <Button type="primary">报名 {next.title}</Button>
          </Link>
        )}
      </div>
      <Issue error={seasons.error || board.error} />
      {seasons.isPending ? (
        <Spin />
      ) : !season ? (
        <Empty description="暂无赛季" />
      ) : (
        <Card>
          <div className="fw-line">
            <select
              aria-label="选择赛季"
              value={season.season_id}
              onChange={(e) => {
                choose(e.target.value);
                view('');
              }}
            >
              {list.map((s) => (
                <option key={s.season_id} value={s.season_id}>
                  {s.title}
                </option>
              ))}
            </select>
            <div>
              {season.start_date} — {season.end_date} · 统一初始资金 ¥{money(season.capital)}
            </div>
          </div>
          <p className="fw-muted">{season.rules} · 按累计净收益率排名 · 仅公开已结算成绩</p>
          {board.data?.waiting && (
            <Alert
              type="info"
              title={'等待全部账户结算' + (board.data.date ? '，当前榜单截至 ' + board.data.date : '')}
            />
          )}
          {board.data && !board.data.waiting && <p>截至 {board.data.date}</p>}
          {board.isPending ? (
            <Spin />
          ) : (
            <Grid
              heads={['名次', '策略', '参赛昵称', '累计净收益', '最大回撤', '成绩']}
              rows={(board.data?.items ?? []).map((v) => [
                v.status === 'withdrawn' ? '已退赛' : v.rank,
                v.display_name,
                v.nickname,
                signed(v.return_rate, true),
                pct(v.max_drawdown),
                <Button type="link" onClick={() => view(v.entry_id)}>
                  查看曲线
                </Button>,
              ])}
            />
          )}
        </Card>
      )}
      <Modal
        open={!!entry}
        title={'赛季净值 · ' + (detail.data?.display_name || '')}
        onCancel={() => view('')}
        footer={null}
        destroyOnHidden
      >
        {detail.error ? (
          <Issue error={detail.error} />
        ) : detail.data ? (
          <Curve rows={detail.data.curve} />
        ) : (
          <Spin />
        )}
      </Modal>
    </>
  );
}
export default function Forward({ view }: { view: 'account' | 'arena' | 'new' }) {
  const owner = useTokenStore((s) => s.userId);
  return (
    <section className="fw" key={owner}>
      <nav>
        <Link className={view !== 'arena' ? 'on' : ''} to="/forward">
          我的模拟盘
        </Link>
        <Link className={view === 'arena' ? 'on' : ''} to="/forward/arena">
          策略竞技场
        </Link>
      </nav>
      {view === 'arena' ? <Arena /> : view === 'account' ? <Accounts /> : <Create />}
    </section>
  );
}
