import { useState } from 'react'
import { Link } from 'react-router-dom'
import Database from './Database'
import { useOverview } from './useOverview'
import { Skeleton } from 'antd'
import { clock, windows, type Props } from './api'
type Points = [string, number | null][]
type Row = {
  type: string
  unit: string
  name: string
  active: boolean
  outcome: string
  lastAt: string
  completePct: number
  dataset: string
  route: string
  status: string
  count: number
}
type Panel = {
  state: string
  reason?: string
  sampledAt?: string
  values: Record<string, number>
  series: Record<string, Points>
  rows: Row[]
}
type Board = {
  start: string
  end: string
  updatedAt: string
  sections: Record<string, Panel>
}
function num(v?: number, suffix = '') {
  return v == null
    ? '—'
    : v.toLocaleString('en-US', { maximumFractionDigits: 2 }) + suffix
}
function Trend({
  points = [],
  mini = false,
}: {
  points?: Points
  mini?: boolean
}) {
  const values = points.flatMap(([, v]) => (v == null ? [] : [v]))
  if (!values.length) return mini ? null : <p>暂无采样</p>
  const peak = Math.max(...values)
  const max = Math.max(peak, 1)
  const [first, last] = [
    Date.parse(points[0][0]),
    Date.parse(points.at(-1)![0]),
  ]
  const h = mini ? 52 : 188
  const d = points
    .map(([t, v], i) =>
      v == null
        ? ''
        : (i && points[i - 1][1] != null ? 'L' : 'M') +
          ((Date.parse(t) - first) / Math.max(last - first, 1)) * 600 +
          ' ' +
          (h - 3 - (v / max) * (h - 10)),
    )
    .join(' ')
  return (
    <>
      <svg
        className={mini ? 'ops-spark' : 'ops-trend'}
        viewBox={'0 0 600 ' + h}
        preserveAspectRatio="none"
      >
        <path
          stroke="currentColor"
          vectorEffect="non-scaling-stroke"
          strokeWidth="2"
          fill="none"
          d={d}
        />
      </svg>
      {!mini && (
        <div className="ops-row">
          <small>{clock(points[0][0])}</small>
          <small>峰值 {num(peak)}</small>
          <small>{clock(points.at(-1)?.[0])}</small>
        </div>
      )}
    </>
  )
}
function History({ points = [] }: { points?: Points }) {
  if (!points.length) return null
  const step = Math.ceil(points.length / 30)
  return (
    <div className="ops-history">
      {Array.from({ length: Math.ceil(points.length / step) }, (_, i) => {
        const bucket = points.slice(i * step, (i + 1) * step)
        const state = bucket.some(([, v]) => v === 0)
          ? '离线'
          : bucket.some(([, v]) => v === 1)
            ? '在线'
            : '无采样'
        return (
          <i
            key={i}
            title={clock(bucket[0][0]) + ' ' + state}
            style={{
              background:
                state === '在线'
                  ? '#1ea880'
                  : state === '离线'
                    ? '#ff6976'
                    : '#384554',
            }}
          />
        )
      })}
    </div>
  )
}
function Notice({ p }: { p: Panel }) {
  return p.state === 'error' ? (
    <p>数据暂不可用</p>
  ) : p.state === 'empty' ? (
    <p>暂无采样</p>
  ) : p.reason ? (
    <p>部分数据不可用</p>
  ) : null
}
export default function Monitor(props: Props & { home: boolean }) {
  const [database, open] = useState(false)
  if (!props.home && database)
    return <Database {...props} back={() => open(false)} />
  return <Overview {...props} open={() => open(true)} />
}

function Overview({
  open,
  deny,
  initial,
  home,
}: Props & { home: boolean; open: () => void }) {
  const { body, set, refresh, interval, setIntervalSeconds, data, error } =
    useOverview<Board>({ deny, initial, home })
  const [metric, pick] = useState('qps')
  const { traffic, host, api, tasks } = data?.sections ?? {}
  const range = { window: body.window, start: data?.start, end: data?.end }

  return (
    <>
      <div className="ops-row ops-title">
        <h1>{home ? '管理首页' : '监控概览'}</h1>
        <div className="ops-tools">
          {!home && <button onClick={open}>数据库监控</button>}
          <small>北京时间 {clock(data?.updatedAt)} 更新</small>
          {Object.entries(windows).map(([k, v]) => (
            <button
              className={body.window === k ? 'selected' : ''}
              key={k}
              onClick={() => set({ window: k })}
            >
              {v}
            </button>
          ))}
          {!home &&
            (body.end ? (
              <small>已固定时间</small>
            ) : (
              <label>
                自动刷新{' '}
                <select
                  aria-label="自动刷新"
                  value={interval}
                  onChange={(e) => setIntervalSeconds(Number(e.target.value))}
                >
                  {[0, 5, 10, 30, 60, 300].map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? '关闭' : n < 60 ? n + ' 秒' : n / 60 + ' 分钟'}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {body.end && (
            <button onClick={() => set({ window: body.window })}>
              恢复实时
            </button>
          )}
          <button onClick={refresh}>刷新</button>
        </div>
      </div>
      {data && error && (
        <p role="status">
          数据已过期，上次更新 {clock(data.updatedAt)}{' '}
          <button onClick={refresh}>重试</button>
        </p>
      )}
      {error && !data ? (
        <p>
          {error} <button onClick={refresh}>重试</button>
        </p>
      ) : !data ? (
        <Skeleton active />
      ) : (
        <>
          <div className="ops-grid ops-stats">
            {(
              [
                ['访问请求', traffic, 'requests', '次请求'],
                ['API 吞吐量', api, 'qps', '请求 / 秒'],
                ['请求成功率', api, 'successPct', 'API · 2xx / 3xx'],
                ['HTTP 5xx', traffic, 'http5xx', ''],
              ] as const
            ).map(([name, p, k, sub]) => (
              <section key={k} className="ops-panel">
                <small>{name}</small>
                <strong>
                  {num(p.values[k], k === 'successPct' ? '%' : '')}
                </strong>
                {sub ? (
                  <small>{sub}</small>
                ) : (
                  <Link
                    to="/admin/logs"
                    state={{ ...range, kind: 'access', status: '5xx' }}
                  >
                    查看错误日志 →
                  </Link>
                )}
                <Trend mini points={p.series[k]} />
              </section>
            ))}
          </div>
          {(traffic.state !== 'ok' || traffic.reason) && <Notice p={traffic} />}
          {!home && (
            <div className="ops-grid ops-columns">
              <section className="ops-panel">
                <div className="ops-row">
                  <h2>API 请求趋势</h2>
                  <div>
                    {['qps', 'successPct'].map((k) => (
                      <button
                        key={k}
                        className={metric === k ? 'selected' : ''}
                        onClick={() => pick(k)}
                      >
                        {k === 'qps' ? 'QPS' : '成功率 %'}
                      </button>
                    ))}
                  </div>
                </div>
                <Notice p={api} />
                {api.state === 'ok' && <Trend points={api.series[metric]} />}
              </section>
              <section className="ops-panel">
                <div className="ops-row">
                  <h2>服务状态</h2>
                  <small>采样于 {clock(api.sampledAt)}</small>
                </div>
                {api.rows
                  .filter((r) => r.type === 'service')
                  .map((r) => (
                    <div className="ops-row ops-item" key={r.name}>
                      <span>
                        {r.name.replace(/^quantlab@|\.service$/g, '')}
                      </span>
                      <History points={api.series['service:' + r.name]} />
                      <b className={r.active ? 'up' : 'down'}>
                        {r.active ? '● 在线' : '● 离线'}
                      </b>
                    </div>
                  ))}
                {!api.rows.some((r) => r.type === 'service') && (
                  <p>暂无服务快照</p>
                )}
              </section>
              <section className="ops-panel">
                <div className="ops-row">
                  <h2>同步任务</h2>
                  <Link to="/admin/logs" state={{ ...range, kind: 'task' }}>
                    全部任务日志 →
                  </Link>
                </div>
                {tasks.sampledAt && (
                  <small>采样于 {clock(tasks.sampledAt)}</small>
                )}
                <Notice p={tasks} />
                {tasks.rows.map((r) =>
                  r.type === 'progress' ? (
                    <div className="ops-row ops-item" key={r.dataset}>
                      {r.dataset}
                      <progress max="100" value={r.completePct} />
                      {num(r.completePct, '%')}
                    </div>
                  ) : (
                    <div className="ops-row ops-item" key={r.unit}>
                      {r.unit}
                      <small>{clock(r.lastAt)}</small>
                      {r.outcome === 'success'
                        ? '已完成'
                        : r.outcome === 'failed'
                          ? '失败'
                          : '状态未知'}
                      <Link
                        to="/admin/logs"
                        state={{ ...range, kind: 'task', unit: r.unit }}
                      >
                        查看日志
                      </Link>
                    </div>
                  ),
                )}
              </section>
              <section className="ops-panel">
                <div className="ops-row">
                  <h2>主机资源</h2>
                  <small>采样于 {clock(host.sampledAt)}</small>
                </div>
                <Notice p={host} />
                {host.state === 'ok' &&
                  Object.entries({
                    cpuPct: 'CPU',
                    memoryPct: '内存',
                    rootDiskPct: '根磁盘',
                  }).map(([k, v]) => (
                    <details key={k}>
                      <summary className="ops-item">
                        <span className="ops-row">
                          {v} <b>{num(host.values[k], '%')}</b>
                        </span>
                        {host.values[k] != null && (
                          <progress value={host.values[k]} max="100" />
                        )}
                      </summary>
                      <Trend points={host.series[k]} />
                    </details>
                  ))}
              </section>
              <section className="ops-panel">
                <h2>接口错误排行</h2>
                {api.rows
                  .filter((r) => r.type === 'error')
                  .map((r) => (
                    <div className="ops-row ops-item" key={r.route + r.status}>
                      {r.route} <code>{r.status}</code>
                      <b>{r.count} 次</b>
                    </div>
                  ))}
                {!api.rows.some((r) => r.type === 'error') && (
                  <p>{api.reason ? '数据暂不可用' : '暂无记录'}</p>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </>
  )
}
