import { Skeleton } from 'antd'
import { clock, windows, type Props } from './api'
import { useOverview } from './useOverview'
import './database.css'

type Status = {
  state: string
  sampledAt?: string
  coveredTo?: string
  gaps?: string[][]
}
type Table = {
  unsupported?: boolean
  tableId: string
  schema: string
  name: string
  rows: string | null
  bytes: string | null
  dataBytes: string | null
  indexBytes: string | null
  growth: string | null
  scansPerMin: number | null
  writesPerMin: number | null
  seqScan: string
  idxScan: string
  inserted: string
  updated: string
  deleted: string
  growthFrom?: string
  sampledAt?: string
}
type Slow = {
  fingerprint: string
  template: string | null
  count: number
  totalMs: number
  avgMs: number
  maxMs: number
  lastAt: string
}
type Point = {
  at: string
  bytes?: string
  scansPerMin?: number | null
  writesPerMin?: number | null
}
type Board = {
  start: string
  end: string
  updatedAt: string
  databases: string[]
  database: string
  capacity: Status
  activity: Status
  slow: Status
  thresholdMs: number
  tables: Table[]
  tableTotal: number
  slowRows: Slow[]
  slowTotal: number
  trend: Point[]
}

function num(value?: number | string | null) {
  return value == null
    ? '—'
    : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}
function size(value?: string | null) {
  if (value == null) return '—'
  const power = Math.min(
    4,
    Math.floor(Math.log2(Math.max(1, Math.abs(+value))) / 10),
  )
  return (
    num(+value / 1024 ** power) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][power]
  )
}
function State({ title, value }: { title: string; value: Status }) {
  return (
    <div className={'db-status ' + value.state}>
      <strong>{title}</strong>{' '}
      {value.state === 'ok'
        ? '正常'
        : value.state === 'partial'
          ? '数据不完整'
          : '暂无采样'}
      <small>
        采样 {clock(value.sampledAt)} · 截至 {clock(value.coveredTo)}
      </small>
      {!!value.gaps?.length && (
        <details>
          <summary>缺失时段</summary>
          {value.gaps.map(([a, b]) => (
            <div key={a}>
              {clock(a)} – {clock(b)}
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
function Trend({
  points,
  field,
  title,
}: {
  points: Point[]
  field: 'bytes' | 'scansPerMin' | 'writesPerMin'
  title: string
}) {
  const samples = points.filter((p) => field in p)
  const from = Date.parse(samples[0]?.at)
  const span = Date.parse(samples.at(-1)?.at ?? '') - from
  const valid = samples.filter((p) => p[field] != null)
  const peak = Math.max(0, ...valid.map((p) => Number(p[field])))
  let move = true
  const line = samples
    .map((p, i) => {
      if (p[field] == null) {
        move = true
        return ''
      }
      const cmd =
        move ||
        Date.parse(p.at) - Date.parse(samples[i - 1].at) >
          (field === 'bytes' ? 350000 : 90000)
          ? 'M'
          : 'L'
      move = false
      return (
        cmd +
        (300 * (Date.parse(p.at) - from)) / Math.max(1, span) +
        ',' +
        (58 - (54 * Number(p[field])) / (peak || 1))
      )
    })
    .join(' ')
  return (
    <div>
      {title} ·{' '}
      {valid.length < 2
        ? '样本不足'
        : '峰值 ' + (field === 'bytes' ? size(String(peak)) : num(peak))}
      <svg viewBox="0 0 300 60" role="img" aria-label={title}>
        <path d={line} stroke="currentColor" strokeWidth="2" fill="none" />
      </svg>
      <small>
        {clock(samples[0]?.at)} – {clock(samples.at(-1)?.at)}
      </small>
    </div>
  )
}

export default function Database({
  back,
  ...props
}: Props & { back: () => void }) {
  const { body, set, refresh, interval, setIntervalSeconds, data, error } =
    useOverview<Board>({ ...props, home: false, database: true })
  const change = (patch: Partial<typeof body>) =>
    set({
      ...body,
      end: undefined,
      tablePage: 1,
      slowPage: 1,
      tableId: undefined,
      ...patch,
    })
  function pager(key: 'tablePage' | 'slowPage', total: number) {
    const page = body[key] ?? 1
    if (total <= 50 && page === 1) return null
    const go = (n: number) =>
      set({
        ...body,
        end: data?.end,
        [key]: n,
        tableId: key === 'tablePage' ? undefined : body.tableId,
      })
    return (
      <div className="ops-tools">
        <button disabled={page <= 1} onClick={() => go(page - 1)}>
          上一页
        </button>
        {page} / {Math.ceil(total / 50)}
        <button disabled={page * 50 >= total} onClick={() => go(page + 1)}>
          下一页
        </button>
      </div>
    )
  }
  return (
    <section className="db-board">
      <div className="ops-row ops-title ops-tools">
        <h1>数据库监控</h1>
        <button onClick={back}>返回监控概览</button>
      </div>
      <div className="ops-tools">
        <select
          aria-label="业务库"
          value={body.database ?? data?.database ?? ''}
          onChange={(e) =>
            change({ database: e.target.value, tableId: undefined })
          }
        >
          {data?.databases.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {Object.entries(windows).map(([k, v]) => (
          <button
            key={k}
            className={body.window === k ? 'selected' : ''}
            onClick={() => change({ window: k })}
          >
            {v}
          </button>
        ))}
        {body.end ? (
          <button onClick={() => change({})}>恢复实时</button>
        ) : (
          <label>
            自动刷新{' '}
            <select
              aria-label="自动刷新"
              value={interval}
              onChange={(e) => setIntervalSeconds(+e.target.value)}
            >
              {[0, 5, 10, 30, 60, 300].map((n) => (
                <option key={n} value={n}>
                  {n ? n + ' 秒' : '关闭'}
                </option>
              ))}
            </select>
          </label>
        )}
        <button onClick={refresh}>刷新</button>
      </div>
      {error && <p role="alert">{error} · 请重试或返回概览</p>}
      {!data && !error && <Skeleton active />}
      {data && (
        <>
          <small>
            北京时间 {clock(data.start)} – {clock(data.end)} ·{' '}
            {clock(data.updatedAt)} 更新
          </small>
          <div className="db-grid">
            <State title="表规模" value={data.capacity} />
            <State title="使用频率" value={data.activity} />
            <State title="慢 SQL" value={data.slow} />
          </div>
          <div className="ops-row">
            <h2>表规模与使用频率</h2>
            <div className="ops-tools">
              <select
                aria-label="表排序"
                value={body.tableSort ?? 'bytes'}
                onChange={(e) => change({ tableSort: e.target.value })}
              >
                {Object.entries({
                  bytes: '总占用',
                  rows: '估算行数',
                  growth: '净增长',
                  scans: '扫描频率',
                  writes: '写入速率',
                }).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  change({
                    tableOrder: body.tableOrder === 'asc' ? 'desc' : 'asc',
                  })
                }
              >
                {body.tableOrder === 'asc' ? '升序 ↑' : '降序 ↓'}
              </button>
            </div>
          </div>
          <small>
            点击表名查看趋势。扫描次数和写入行数与 SQL 调用次数不同。—
            表示样本不足。
          </small>
          <div className="db-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '逻辑表',
                    '总占用',
                    '净增长',
                    '估算行数',
                    '数据',
                    '索引',
                    '扫描/分',
                    '写入行/分',
                    '顺序 / 索引扫描',
                    '插入 / 更新 / 删除',
                    '容量起止',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.tables.map((t) => (
                  <tr key={t.tableId}>
                    <td>
                      <button
                        aria-pressed={body.tableId === t.tableId}
                        onClick={() =>
                          set({
                            ...body,
                            tableId:
                              body.tableId === t.tableId
                                ? undefined
                                : t.tableId,
                          })
                        }
                      >
                        {t.schema}.{t.name}
                      </button>
                      {t.unsupported && <small>分块统计不可用</small>}
                    </td>
                    <td>{size(t.bytes)}</td>
                    <td>{size(t.growth)}</td>
                    <td>{num(t.rows)}</td>
                    <td>{size(t.dataBytes)}</td>
                    <td>{size(t.indexBytes)}</td>
                    <td>{num(t.scansPerMin)}</td>
                    <td>{num(t.writesPerMin)}</td>
                    <td>
                      {num(t.seqScan)} / {num(t.idxScan)}
                    </td>
                    <td>
                      {num(t.inserted)} / {num(t.updated)} / {num(t.deleted)}
                    </td>
                    <td>
                      {clock(t.growthFrom)} – {clock(t.sampledAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.tables.length && (
            <p>暂无可排名的表。请检查采样状态或切换排序。</p>
          )}
          {pager('tablePage', data.tableTotal)}
          {body.tableId && (
            <div>
              <h2>
                {data.tables.find((t) => t.tableId === body.tableId)?.name} ·
                使用趋势
              </h2>
              <div className="db-grid">
                <Trend points={data.trend} field="bytes" title="总占用" />
                <Trend
                  points={data.trend}
                  field="scansPerMin"
                  title="扫描/分"
                />
                <Trend
                  points={data.trend}
                  field="writesPerMin"
                  title="写入行/分"
                />
              </div>
            </div>
          )}
          <div className="ops-row ops-tools">
            <h2>慢 SQL · ≥ {num(data.thresholdMs)} ms</h2>
            <select
              aria-label="慢 SQL 排序"
              value={body.slowSort ?? 'total'}
              onChange={(e) => change({ slowSort: e.target.value })}
            >
              <option value="total">累计耗时</option>
              <option value="max">最大耗时</option>
            </select>
          </div>
          {data.slowRows.length === 0 ? (
            <p>
              {data.slow.state === 'ok'
                ? '该时段无慢 SQL'
                : '采集不完整，无法判断'}
            </p>
          ) : (
            <div className="db-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      '脱敏模板',
                      '指纹',
                      '慢执行次数',
                      '累计 ms',
                      '平均 ms',
                      '最大 ms',
                      '最近完成',
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.slowRows.map((r) => (
                    <tr key={r.fingerprint}>
                      <td>{r.template ?? '—'}</td>
                      <td>{r.fingerprint}</td>
                      <td>{num(r.count)}</td>
                      <td>{num(r.totalMs)}</td>
                      <td>{num(r.avgMs)}</td>
                      <td>{num(r.maxMs)}</td>
                      <td>{clock(r.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pager('slowPage', data.slowTotal)}
        </>
      )}
    </section>
  )
}
