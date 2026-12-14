import { useState, lazy, Suspense } from 'react';
import { App, Alert, Button, Empty, Spin, Progress, Space } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { BacktestJob, PerformanceReport } from '@/types';
import { backtestApi as api } from '@/api/backtest';
import { planSignature } from './studio';
import { restore, signature, usable, type Settings } from './policy';
import { useTokenStore } from '@/store/auth';

const Curve = lazy(() => import('./WorkbenchCurve'));
const tabs = ['回测结果', '订单', '成交', '持仓', '决策日志', '历史回测', '版本对比'];
const percent = (v: number) => (Number.isFinite(v) ? (v * 100).toFixed(2) + '%' : '—');
const stateLabel: Record<string, string> = {
  CREATED: '已创建',
  QUEUED: '排队中',
  RUNNING: '运行中',
  FAILED: '失败',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};
const active = (v?: string) => !!v && ['CREATED', 'QUEUED', 'RUNNING'].includes(v);
const owned = (job: BacktestJob, uid: number, sid: number) => job?.strategy_id === sid && job.user_id === uid;
const labels: Record<keyof Settings, string> = {
  start: '起始日',
  end: '结束日',
  max: '最多持有（只）',
  budget: '单股预算 %',
  steps: '分批比例 %',
  add: '加仓条件',
  trim: '减仓条件',
  ratio: '减仓比例 %',
  mode: '调仓方式',
  period: '调仓周期',
  freeze: '禁止增仓 %',
  exit: '强制清仓 %',
};
const choices: Record<string, string> = {
  weekly: '每周',
  daily: '每日',
  monthly: '每月',
  rotate: '换股',
  weight: '仅调整权重',
};
function SnapshotFields({ value, previous }: { value: Settings; previous?: Settings }) {
  const keys = (Object.keys(labels) as (keyof Settings)[]).filter(
    (k) => !previous || value[k] !== previous[k],
  );
  function format(k: keyof Settings, v: string) {
    if (!v) return k === 'budget' ? '按名额等分' : '未设置';
    return k === 'mode' || k === 'period' ? choices[v] || v : v;
  }
  return (
    <div style={{ maxHeight: '45vh', overflow: 'auto', overflowWrap: 'anywhere' }}>
      {keys.length === 0 && '参数一致'}
      {keys.map((k) => (
        <div key={k}>
          {labels[k]} {previous && format(k, previous[k]) + ' → '}
          {format(k, value[k])}
        </div>
      ))}
    </div>
  );
}
type Props = {
  uid: number;
  sid: number;
  jobId: number;
  setJob: (id: number) => void;
  version?: number;
  dirty: boolean;
  settings: Settings;
  onRestore: (v: Settings) => void;
  submitted?: { id: number; version: number; signature: string };
};

function DataTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <Empty description="暂无记录" />;
  return (
    <div className="wb-scroll">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Metrics({ r }: { r: PerformanceReport }) {
  return (
    <div className="wb-metrics">
      {[
        ['累计收益', percent(r.total_return)],
        ['年化收益', percent(r.annual_return)],
        ['最大回撤', percent(r.max_drawdown)],
        ['夏普比率', r.sharpe_ratio?.toFixed(2)],
        ['胜率', percent(r.win_rate)],
      ].map(([k, v]) => (
        <div key={k}>
          {k}
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
const translation: Record<string, string> = {
  BUY: '买入',
  SELL: '卖出',
  FILLED: '已成交',
  PENDING: '待成交',
  REJECTED: '已拒绝',
  CANCELED: '已取消',
  entry: '建仓',
  add: '加仓',
  trim: '减仓',
  exit: '清仓',
  liquidate: '强制清仓',
  rebalance: '调仓',
  rotate_out: '换股移出',
  entry_condition_false: '未满足买入条件',
  held_or_pending: '持有或待成交',
  below_lot: '不足一手',
  no_price: '无报价',
  no_budget: '无可用预算',
  not_selected: '未入选',
  budget_gap: '超出预算',
};
function reason(raw = '') {
  const [action, target] = raw.split(' target=');
  return (translation[action] || action) + (target ? '，目标 ' + target + ' 股' : '');
}
function daily(raw = '') {
  const match = /^v1:(signal|weight|rotate) select=(true|false) freeze=(true|false) exit=(true|false)$/.exec(
    raw,
  );
  if (!match) return raw;
  return [
    choices[match[1]] || '信号交易',
    match[2] === 'true' ? '执行选股' : '跳过选股',
    match[3] === 'true' && '禁止增仓',
    match[4] === 'true' && '强制清仓',
  ]
    .filter(Boolean)
    .join(' · ');
}
async function details(id: number, tab: number) {
  if (tab === 1)
    return (
      <DataTable
        head={['标的', '方向', '数量', '状态', '说明']}
        rows={(await api.getOrders(id)).items.map((o) => [
          o.stock_code,
          reason(o.side),
          o.quantity,
          reason(o.status),
          reason(o.reason),
        ])}
      />
    );
  if (tab === 2)
    return (
      <DataTable
        head={['订单', '标的', '成交价', '数量', '佣金']}
        rows={(await api.getTrades(id)).items.map((o) => [
          o.order_id,
          o.stock_code,
          o.price,
          o.quantity,
          o.commission,
        ])}
      />
    );
  if (tab === 3)
    return (
      <DataTable
        head={['持仓日', '标的', '数量', '成本', '市值']}
        rows={(await api.getPositions(id)).map((o) => [
          o.trade_date,
          o.stock_code,
          o.quantity,
          o.cost_price,
          o.market_value,
        ])}
      />
    );
  const logs = await api.getExplanations(id);
  return (
    <DataTable
      head={['交易日', '运行决策', '候选与原因', '提交订单']}
      rows={logs.map((o) => [
        o.trade_date,
        daily(o.rebalance_reason),
        o.buy_signals?.map((s) => s.stock_code + ' ' + reason(s.reason)).join(' · '),
        o.submitted_orders
          ?.map((s) => s.stock_code + ' ' + reason(s.side) + ' ' + s.quantity + ' ' + reason(s.reason))
          .join(' · '),
      ])}
    />
  );
}
export default function Results({
  uid,
  sid,
  jobId: id,
  setJob,
  version,
  dirty,
  settings,
  onRestore,
  submitted,
}: Props) {
  const { modal } = App.useApp();
  const [tab, setTab] = useState(0);
  const [other, setOther] = useState(0);
  const key = ['workbench', uid, sid];
  const history = useQuery({
    queryKey: [...key, 'history'],
    queryFn: () => api.list({ strategy_id: sid, user_id: uid, limit: 100 }),
    enabled: !!sid && (tab === 5 || tab === 6),
    retry: false,
  });
  const jobs = (history.data?.items ?? []).filter((j) => owned(j, uid, sid));
  const lookup = async (jobId: number) => {
    const res = await api.get(jobId);
    if (!owned(res.job, uid, sid) || res.job.id !== jobId) throw Error('任务与账号或策略不匹配');
    return res;
  };
  const task = useQuery({
    queryKey: [...key, id, 'job'],
    queryFn: () => lookup(id),
    enabled: !!id && !!sid,
    retry: false,
    refetchInterval: (q) => (!q.state.error && active(q.state.data?.job.status) ? 3000 : false),
  });
  const job = task.isError ? undefined : task.data?.job;
  const config = task.data?.config;
  const snapshot =
    job && config ? restore({ ...config, start_date: job.start_date, end_date: job.end_date }) : undefined;
  const done = job?.status === 'COMPLETED';
  const checkedReport = async (jobId: number) => {
    const r = await api.getReport(jobId);
    if (r.job_id !== jobId) throw Error('报告任务不匹配');
    return r;
  };
  const report = useQuery({
    queryKey: [...key, id, 'report'],
    queryFn: () => checkedReport(id),
    enabled: done && (tab === 0 || tab === 6),
    retry: false,
  });
  const detail = useQuery({
    queryKey: [...key, id, 'detail', tab],
    queryFn: () => details(id, tab),
    enabled: done && tab >= 1 && tab <= 4,
    retry: false,
  });
  const second = jobs.find((x) => x.id === other && x.id !== id && x.status === 'COMPLETED');
  const compared = useQuery({
    queryKey: [...key, other, 'report'],
    queryFn: () => checkedReport(other),
    enabled: tab === 6 && done && !!second && !history.isError,
    retry: false,
  });
  const same = second && job?.start_date === second.start_date && job?.end_date === second.end_date;
  const mismatch =
    submitted?.id === id &&
    job &&
    (submitted.version !== job.version_id ||
      submitted.signature !==
        (config?.trading_plan
          ? planSignature(config.trading_plan, job.start_date, job.end_date)
          : signature(snapshot)));
  const r = report.data,
    b = compared.data;
  const failure = (q: { error: Error | null; refetch: () => unknown }) => (
    <Alert
      type="error"
      title={q.error?.message || '加载失败'}
      action={<Button onClick={() => void q.refetch()}>重试</Button>}
    />
  );
  function render() {
    if (tab === 5 || (tab === 6 && history.isError)) {
      if (history.isError) return failure(history);
      if (!sid) return '保存策略后可查看历史回测';
      if (history.isLoading) return <Spin />;
      return (
        <DataTable
          head={['任务', '策略版本', '区间', '状态', '操作']}
          rows={jobs.map((j) => [
            j.id,
            '#' + j.version_id,
            j.start_date + ' 至 ' + j.end_date,
            stateLabel[j.status] || j.status,
            <Button
              onClick={() => {
                setJob(j.id);
                setOther(0);
                setTab(0);
              }}
            >
              查看 #{j.id}
            </Button>,
          ])}
        />
      );
    }
    if (!id) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="运行回测或从历史中选择任务" />;
    if (task.isError) return failure(task);
    if (!job) return <Spin />;
    if (active(job.status)) return <Progress percent={Math.floor((job.progress ?? 0) * 100)} />;
    if (!done)
      return <Alert type="warning" title={job.error_message || stateLabel[job.status] || job.status} />;
    if (tab > 0 && tab < 5) return detail.isError ? failure(detail) : (detail.data ?? <Spin />);
    if (report.isError) return failure(report);
    if (!r) return <Spin />;
    if (!usable(r)) return <Empty description="暂无有效报告" />;
    if (tab === 6) {
      return (
        <>
          <select
            aria-label="选择对比任务"
            value={second?.id || 0}
            onChange={(e) => setOther(Number(e.target.value))}
          >
            <option value={0}>选择另一已完成任务</option>
            {jobs
              .filter((j) => j.id !== id && j.status === 'COMPLETED')
              .map((j) => (
                <option key={j.id} value={j.id}>
                  任务 #{j.id} · 版本 #{j.version_id}
                </option>
              ))}
          </select>
          {second &&
            (compared.isError ? (
              failure(compared)
            ) : !b ? (
              <Spin />
            ) : !usable(b) ? (
              '对比任务暂无有效报告'
            ) : (
              <>
                <DataTable
                  head={['任务', '版本', '区间', '累计收益', '回撤']}
                  rows={(
                    [
                      [job, r],
                      [second, b],
                    ] as const
                  ).map(([j, m]) => [
                    j.id,
                    j.version_id,
                    j.start_date + ' 至 ' + j.end_date,
                    percent(m.total_return),
                    percent(m.max_drawdown),
                  ])}
                />
                {same ? (
                  <Suspense fallback={<Spin />}>
                    <Curve first={r} second={b} />
                  </Suspense>
                ) : (
                  '日期区间不同，仅对比指标'
                )}
              </>
            ))}
        </>
      );
    }
    return (
      <>
        <Metrics r={r} />
        <Suspense fallback={<Spin />}>
          <Curve first={r} />
        </Suspense>
      </>
    );
  }
  return (
    <section className="wb-results wb-box" id="wb-results" tabIndex={-1}>
      <nav>
        {tabs.map((label, i) => (
          <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {label}
          </button>
        ))}
      </nav>
      {job && (
        <Space wrap>
          <b>任务 #{job.id}</b>
          <span>
            版本 #{job.version_id} · {stateLabel[job.status] ?? job.status}
          </span>
          <span>
            {config?.trading_plan ? '决策 V2' : snapshot ? '决策 V1' : '旧模式或未确认'} · {job.start_date} 至{' '}
            {job.end_date}
          </span>
          <Link to={'/backtests/' + id}>完整详情</Link>
          {snapshot && (
            <Button
              onClick={() =>
                modal.confirm({
                  title: '覆盖当前回测参数？',
                  content: (
                    <>
                      <p>恢复任务 #{id} 的配置，保留当前策略规则。</p>
                      <SnapshotFields value={snapshot} previous={settings} />
                    </>
                  ),
                  onOk: () => {
                    if (uid === useTokenStore.getState().userId) onRestore(snapshot);
                  },
                })
              }
            >
              复用参数
            </Button>
          )}
        </Space>
      )}
      {job && config?.trading_plan && (
        <details>
          <summary>
            交易快照 · 最多 {config.trading_plan.max_positions} 只 · 建仓{' '}
            {config.trading_plan.buy_steps.length} 批 · 减仓 {config.trading_plan.trim_steps?.length ?? 0} 批
          </summary>
          {[...config.trading_plan.buy_steps, ...(config.trading_plan.trim_steps ?? [])].map((v, i) => (
            <div key={i}>
              {i < config.trading_plan!.buy_steps.length ? '买入' : '减仓'} · {+(100 * v.ratio).toFixed(6)}% ·{' '}
              {v.expression || (config.trading_plan!.entry_mode === 'direct' ? '直接建仓' : '首次买入公式')}
            </div>
          ))}
        </details>
      )}
      {job && snapshot && (
        <details>
          <summary>查看任务实际参数</summary>
          <SnapshotFields value={snapshot} />
        </details>
      )}
      {job && mismatch && <Alert type="warning" title="实际版本或参数与提交不一致，请核对任务配置" />}
      {job &&
        (dirty ||
          version !== job.version_id ||
          (snapshot && signature(snapshot) !== signature(settings))) && (
          <p className="wb-warn">当前输入与任务快照可能不同，结果仍属于原任务。</p>
        )}
      <div className="wb-body">{render()}</div>
    </section>
  );
}
