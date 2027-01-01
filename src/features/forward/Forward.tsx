import { FilterNote } from '../FilterNote';
import { useState, useEffect, useRef } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useLocation, useSearchParams, Link } from 'react-router-dom';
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
  type Preview,
} from './api';
import './forward.css';
import {
  TrackingList,
  ManageAccount,
  useSyncAccounts,
  notifyAccounts,
  money,
  pct,
  signed,
  status as accountStatus,
} from './TrackingList';
import { useSchedule, useAccounts } from './api';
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
  ...accountStatus,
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
  const location = useLocation(),
    draftKey = ['forward', owner, 'draft', location.key];
  const qc = useQueryClient();
  const [draft] = useState(() =>
    qc.getQueryData<{
      strategy: string;
      version: string;
      season: string;
      contest: boolean;
      date: string;
      capital: string;
      nickname: string;
      title: string;
      consent: boolean;
    }>(draftKey),
  );
  const initial = draft?.strategy ?? params.get('strategy') ?? '';
  const [strategy, setStrategy] = useState(/^[1-9]\d*$/.test(initial) ? initial : ''),
    [version, setVersion] = useState(draft?.version || params.get('version') || '');
  const [contest, setContest] = useState(draft?.contest ?? params.has('season')),
    [season, setSeason] = useState(draft?.season || params.get('season') || '');
  const [date, setDate] = useState(
      draft?.date ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
    ),
    [capital, setCapital] = useState(draft?.capital ?? '1000000');
  const [nickname, setNick] = useState(draft?.nickname ?? ''),
    [title, setTitle] = useState(draft?.title ?? ''),
    [consent, setConsent] = useState(draft?.consent ?? false);
  const [preview, setPreview] = useState<Preview>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const key = useRef('');
  const usage = useAccounts('tracking'),
    quota = usage.data?.pages[0].quota;
  const full = !!quota && quota.used >= quota.limit;
  const generation = useRef(0);
  const strategies = useInfiniteQuery({
    queryKey: ['forward', owner, 'picker', 'list'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => strategyApi.forwardList(owner!, pageParam, signal),
    getNextPageParam: (page) => page.next,
    enabled: !!owner,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const versions = useQuery({
    queryKey: ['forward', owner, 'picker', 'versions', strategy],
    queryFn: ({ signal }) => strategyApi.forwardVersions(strategy, signal),
    enabled: !!owner && !!strategy,
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const options = strategies.data?.pages.flatMap((p) => p.items) ?? [];
  const loading = strategies.isFetching || versions.isFetching;
  const valid = versions.data?.items.some(
    (v) => String(v.id) === version && v.can_execute_strategy !== false,
  );
  const unavailable = versions.error instanceof ApiError && [403, 404].includes(versions.error.status);
  function clearStrategy() {
    generation.current++;
    setStrategy('');
    setVersion('');
    setPreview(undefined);
    setError('策略已删除或不可用，请重新选择');
    void qc.invalidateQueries({ queryKey: ['forward', owner, 'picker', 'list'] });
  }
  useEffect(() => {
    if (strategy && unavailable) clearStrategy();
    else if (version && versions.isSuccess && !loading && !valid) {
      setVersion('');
      setPreview(undefined);
      setError('版本不可用，请重新选择版本');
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
  const seasons = useSchedule(contest);
  const chosen = seasons.available.find((s) => s.season_id === season);
  async function submit() {
    if (
      full ||
      !quota ||
      usage.isError ||
      (contest && (!chosen || !consent)) ||
      !valid ||
      loading ||
      strategies.isError ||
      versions.isError ||
      busy
    )
      return;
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
        notifyAccounts(owner, a.account_id);
        void qc.invalidateQueries({ queryKey: ['forward', owner, 'list'] });
        qc.removeQueries({ queryKey: draftKey });
        go('/forward?id=' + a.account_id, { replace: true });
      }
    } catch (e) {
      if (attempt !== generation.current) return;
      if (e instanceof ApiError) {
        if (e.code === 46014) void usage.refetch();
        if (e.code === 46011) {
          clearStrategy();
          return;
        }
        if (e.code === 46003) {
          setVersion('');
          void versions.refetch();
        }
        if (e.code === 46006 && contest) {
          setSeason('');
          void seasons.refetch();
        }
        if (e.status === 409 || e.status === 400) setPreview(undefined);
        if (e.code === 46001 || e.code === 46002) {
          const input = e.code === 46001 ? 'date' : 'number';
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>(`.fw-create input[type="${input}"]`)?.focus(),
          );
        }
        setError(e.message + (e.requestId && e.code < 46001 ? '（请求号 ' + e.requestId + '）' : ''));
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="开启模拟盘" className="fw-create" extra={<Link to="/forward">取消</Link>}>
      <div className="fw-form-hint">
        已用名额 {quota ? quota.used + '/' + quota.limit : '—'}
        <Link
          to="/forward"
          onClick={() =>
            qc.setQueryData(draftKey, {
              strategy,
              version,
              contest,
              season,
              date,
              capital,
              nickname,
              title,
              consent,
            })
          }
        >
          管理跟踪
        </Link>
      </div>
      {usage.isError && (
        <Alert
          type="warning"
          title="名额读取失败"
          action={<Button onClick={() => usage.refetch()}>重试</Button>}
        />
      )}
      {full && <Alert type="warning" title="跟踪名额已满，请先停止跟踪或退出比赛" />}
      {contest && season && !chosen && !seasons.isLoading && (
        <Alert type="warning" title="该场次暂不可报名，请重新选择" />
      )}
      <Issue error={strategies.error || versions.error || seasons.error} />
      {(strategies.isError || versions.isError) && (
        <Button
          onClick={() => {
            void strategies.refetch();
            if (strategy) void versions.refetch();
          }}
        >
          重新加载策略
        </Button>
      )}
      {loading && <Spin />}
      {strategies.isSuccess && !loading && !options.length && !strategies.hasNextPage && !strategy && (
        <Link to="/strategies/new?blank=new">暂无可用策略，创建策略</Link>
      )}
      {strategies.hasNextPage && (
        <Button disabled={loading} onClick={() => void strategies.fetchNextPage()}>
          加载更多策略
        </Button>
      )}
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
              {!loading &&
                !strategies.isError &&
                versions.isSuccess &&
                !options.some((x) => String(x.id) === strategy) && (
                  <option value={strategy}>{versions.data.title}</option>
                )}
              {!loading &&
                !strategies.isError &&
                options.map((x) => (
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
                <select
                  aria-label="赛季"
                  value={season}
                  required
                  onChange={(e) => {
                    setSeason(e.target.value);
                    setConsent(false);
                    setPreview(undefined);
                  }}
                >
                  <option value="">选择可报名赛季</option>
                  {seasons.available.map((s) => (
                    <option key={s.season_id} value={s.season_id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              {chosen && (
                <div>
                  {chosen.title} · 报名截止 {cnTime(chosen.deadline)}
                  <br />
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
              <div>
                <FilterNote mode={preview.filter_mode} start={preview.filter_start} />
              </div>
            </div>
          )}
          {error && <Alert type="error" title={error} />}
          <Button
            htmlType="submit"
            type="primary"
            loading={busy}
            disabled={full || !quota || usage.isError || !valid || (contest && (!chosen || !consent))}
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
                <td data-label={heads[j]} key={j}>
                  {x}
                </td>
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
  const [params] = useSearchParams(),
    loc = useLocation(),
    go = useNavigate();
  const id = params.get('id');
  if (id === null) return <TrackingList key={loc.key} newLink={newLink} />;
  return (
    <>
      <div className="fw-line">
        <Link
          to={loc.state?.group === 'stopped' ? '/forward?group=stopped' : '/forward'}
          onClick={(e) => {
            if (loc.state?.fromList && window.history.state?.idx > 0 && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              go(-1);
            }
          }}
        >
          返回列表
        </Link>
        {newLink}
      </div>
      {/^[1-9]\d*$/.test(id) ? <AccountGate key={id} id={id} /> : <Alert type="error" title="账户不可用" />}
    </>
  );
}
function AccountGate({ id }: { id: string }) {
  const query = useData<Account>('accounts/' + id, true, true);
  if (query.error)
    return (
      <Alert
        type="error"
        title={
          query.error instanceof ApiError && query.error.status === 404 ? '账户不可用' : query.error.message
        }
        action={<Button onClick={() => query.refetch()}>重试</Button>}
      />
    );
  if (!query.data || !query.isFetchedAfterMount) return <Spin />;
  return <Detail a={query.data} />;
}
function Detail({ a }: { a: Account }) {
  const base = 'accounts/' + a.account_id;
  const running = a.status === 'active' || a.status === 'scheduled';
  const orders = useHistory<Order>(base + '/orders', running),
    history = useHistory<Day>(base + '/daily', running);
  const [confirm, set] = useState(false);
  const contest = a.mode === 'contest';
  const items = orders.data?.pages.flatMap((p) => p.items) ?? [],
    plans = items.filter((o) => o.status === 'PENDING'),
    past = items.filter((o) => o.status !== 'PENDING');
  const days = history.data?.pages.flatMap((p) => p.items) ?? [];
  const close = a.settlement;
  const baseNav = days[0]?.benchmark_nav;
  const stats = [
    ['总资产（元）', money(close?.equity)],
    ['累计收益率', signed(close?.return_rate, true)],
    ['结算日盈亏（元）', signed(close?.daily_pnl)],
    ['超额收益（收盘）', baseNav ? signed(String(Number(days[0].nav) - Number(baseNav)), true) : '—'],
    ['最大回撤', <span className="fw-risk">{pct(close?.max_drawdown)}</span>],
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
            {contest ? '公开参赛' : '仅自己可见'} · 首次收盘 {cnTime(a.first_close)} · 最近结算{' '}
            {close?.date ?? '尚未结算'} · 当前估值 ¥{money(a.equity)}
          </div>
        </div>
        {running && <Button onClick={() => set(true)}>{contest ? '退出比赛' : '停止跟踪'}</Button>}
      </div>
      <Issue error={history.error || orders.error} />
      {a.last_outcome === 'skipped' && <Alert type="warning" title="错过开盘执行时间，本轮已跳过，未补单" />}
      <p className="fw-muted">
        <FilterNote mode={a.filter_mode} start={a.filter_start} />
      </p>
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
                    heads={[
                      '模拟成交时间',
                      '入账时间',
                      '标的',
                      '方向',
                      '状态',
                      '数量',
                      '成交价',
                      '费用',
                      '原因',
                    ]}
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
      {confirm && running && <ManageAccount account={a} onClose={() => set(false)} />}
    </>
  );
}
function Arena() {
  const seasons = useSchedule();
  const [id, choose] = useState(''),
    [entry, view] = useState('');
  const list = seasons.data?.items ?? [];
  const season = list.find((s) => s.season_id === id) ?? list.find((s) => s.status === 'active') ?? list[0];

  const base = 'seasons/' + season?.season_id;
  const board = useData<{
    date: string | null;
    close_reason?: string;
    phase?: string;
    waiting: boolean;
    items: Entry[];
  }>(base + '/board', !!season, true);
  const detail = useData<Entry>(base + '/entries/' + entry, !!entry && !!season);
  return (
    <>
      <div className="fw-line">
        <strong className="fw-name">策略竞技场</strong>
      </div>
      <Issue error={seasons.error || board.error} />
      {board.error && <Button onClick={() => board.refetch()}>重试加载榜单</Button>}
      {seasons.error && <Button onClick={() => seasons.refetch()}>重试加载赛事</Button>}
      {seasons.data && !seasons.error && (
        <>
          {seasons.data.schedule_state === 'pending' && (
            <Alert type="info" title="月赛待排期，正在等待交易日历补齐" />
          )}
          {!seasons.available.length && <span className="fw-muted">暂无开放报名</span>}
          {(
            [
              ['报名中', seasons.available],
              ['进行中', list.filter((s) => s.phase === 'active' || s.phase === 'settling')],
              ['已结束', list.filter((s) => s.phase === 'finished')],
            ] as const
          ).map(
            ([label, events]) =>
              events.length > 0 && (
                <section className="fw-season-list" key={label}>
                  <h3>
                    {label} · {events.length}
                  </h3>
                  {events.map((s) => (
                    <div key={s.season_id} className="fw-fixture">
                      <div>
                        <strong>{s.title}</strong>{' '}
                        <Tag>{s.kind === 'monthly' ? '月赛' : s.kind === 'manual' ? '人工赛' : '常规赛'}</Tag>
                        {s.phase === 'settling' && <Tag>结算中</Tag>}
                        <div className="fw-muted">
                          {s.start_date} 至 {s.end_date} · ¥{money(s.capital)}
                        </div>
                        <div className="fw-muted">报名截止 {cnTime(s.deadline)}（上海时间）</div>
                        <details>
                          <summary>比赛规则</summary>
                          {s.rules} · 每场同一策略限报一次，退出后不可重报。
                        </details>
                      </div>
                      {label === '报名中' ? (
                        <Link className="fw-link" to={'/forward/new?season=' + s.season_id}>
                          报名 {s.title}
                        </Link>
                      ) : (
                        <Button
                          onClick={() => {
                            choose(s.season_id);
                            view('');
                            document.getElementById('fw-board')?.scrollIntoView({ block: 'start' });
                          }}
                        >
                          查看榜单
                        </Button>
                      )}
                    </div>
                  ))}
                </section>
              ),
          )}
        </>
      )}
      {seasons.isPending ? (
        <Spin />
      ) : !season ? (
        seasons.error ? null : (
          <Empty description={seasons.data?.schedule_state === 'pending' ? '排期待定' : '暂无赛季'} />
        )
      ) : (
        <Card id="fw-board" title="赛事榜单">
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
          {board.data?.close_reason === 'empty' && <p>无人参赛</p>}
          {board.data?.close_reason === 'all_withdrawn' && <p>所有选手均已退赛，无有效排名</p>}
          {board.data?.phase === 'settling' && <p>末日结算中</p>}
          {board.data?.waiting && (
            <Alert
              type="info"
              title={
                (board.data.date ? '等待全部账户结算' : '暂无成绩，等待首次共同结算') +
                (board.data.date ? '，当前榜单截至 ' + board.data.date : '')
              }
            />
          )}
          {board.data?.date && !board.data.waiting && <p>截至 {board.data.date}</p>}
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
  useSyncAccounts();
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
