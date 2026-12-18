import { useState } from 'react'
import { Link } from 'react-router-dom'
import { clock, useRead, windows, type Props } from './api'
type Line = {
  id: string
  time: string
  kind: string
  level?: string
  status?: string
  unit?: string
  text: string
}
type Page = {
  start: string
  end: string
  items: Line[]
  nextCursor: string | null
}
const sources: Record<string, string> = {
  access: 'Nginx 访问',
  service: '服务日志',
  nginx_error: 'Nginx 错误',
  task: '同步任务',
}
function Highlight({ text, word }: { text: string; word: string }) {
  if (!word) return text
  const lower = (v: string) => v.replace(/[A-Z]/g, (c) => c.toLowerCase())
  const hay = lower(text),
    needle = lower(word),
    parts = []
  let at = 0
  while (at < text.length) {
    const i = hay.indexOf(needle, at)
    if (i < 0) break
    parts.push(
      text.slice(at, i),
      <mark key={i}>{text.slice(i, i + word.length)}</mark>,
    )
    at = i + word.length
  }
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  )
}
function bounds(w: string) {
  const end = Date.now()
  return {
    end: new Date(end).toISOString(),
    start: new Date(
      end - ({ '1h': 60, '24h': 1440 }[w] ?? 15) * 60000,
    ).toISOString(),
  }
}
function local(t: string) {
  return new Date(Date.parse(t) + 8 * 3600000).toISOString().slice(0, 19)
}
export default function Logs({ deny, initial }: Props) {
  const [win, setWin] = useState(initial.window ?? '15m')
  const [period, setPeriod] = useState(() =>
    initial.start && initial.end
      ? { start: initial.start, end: initial.end }
      : bounds(win),
  )
  const [form, update] = useState({
    keyword: '',
    kind: initial.kind ?? '',
    unit: initial.unit ?? '',
    level: '',
    status: initial.status ?? '',
  })
  const [query, set] = useState({ ...form, ...period, cursor: '' })
  const [prev, save] = useState<Line[]>([])
  const [warning, warn] = useState('')
  const { data, error } = useRead<Page>('/logs/search', query, deny)
  const rows = prev.concat(data?.items ?? [])
  const submit = (next = form, span = period) => {
    const duration = Date.parse(span.end) - Date.parse(span.start)
    if (
      !duration ||
      duration < 0 ||
      duration > 86400000 ||
      Date.parse(span.end) > Date.now()
    ) {
      warn('请选择不晚于当前时间且不超过 24 小时的有效区间')
      return
    }
    warn('')
    save([])
    set({ ...next, ...span, keyword: next.keyword.trim(), cursor: '' })
  }
  const select = (value: string) => {
    const span = bounds(value)
    setWin(value)
    setPeriod(span)
    submit(form, span)
  }
  const counts = Array<number>(60).fill(0)
  const start = Date.parse(query.start),
    width = Date.parse(query.end) - start
  for (const r of rows) {
    const i = Math.max(
      0,
      Math.min(59, Math.floor(((Date.parse(r.time) - start) / width) * 60)),
    )
    counts[i]++
  }
  const { kind } = form
  return (
    <>
      <div className="ops-row ops-title">
        <div className="ops-tools">
          <h1>日志搜索</h1>
          <Link
            to="/admin/monitor"
            state={{ window: initial.window, end: initial.end }}
          >
            ← 返回看板
          </Link>
        </div>
        <div className="ops-tools">
          {Object.entries(windows).map(([k, v]) => (
            <button
              key={k}
              className={win === k ? 'selected' : ''}
              onClick={() => select(k)}
            >
              {v}
            </button>
          ))}
          <button onClick={() => setWin('custom')}>自定义</button>
          <button onClick={() => (win === 'custom' ? submit() : select(win))}>
            刷新
          </button>
        </div>
      </div>
      <form
        className="ops-panel ops-tools"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {win === 'custom' && (
          <div className="ops-tools" style={{ width: '100%' }}>
            北京时间
            {(['start', 'end'] as const).map((k) => (
              <input
                key={k}
                aria-label={k === 'start' ? '开始' : '结束'}
                type="datetime-local"
                step="1"
                value={period[k] ? local(period[k]) : ''}
                onChange={(e) =>
                  setPeriod({
                    ...period,
                    [k]: e.target.value
                      ? new Date(e.target.value + '+08:00').toISOString()
                      : '',
                  })
                }
              />
            ))}
          </div>
        )}
        <input
          className="ops-word"
          autoComplete="off"
          aria-label="关键字"
          placeholder="输入关键字，如 market、timeout、同步"
          value={form.keyword}
          onChange={(e) => update({ ...form, keyword: e.target.value })}
        />
        <select
          aria-label="来源"
          value={kind}
          onChange={(e) =>
            update({
              ...form,
              kind: e.target.value,
              status: '',
              unit: '',
              level: '',
            })
          }
        >
          <option value="">全部来源</option>
          {Object.entries(sources).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {(kind === 'service' || kind === 'task') && (
          <input
            aria-label="服务单元"
            placeholder="完整 systemd 单元名"
            value={form.unit}
            onChange={(e) => update({ ...form, unit: e.target.value })}
          />
        )}
        {kind === 'access' ? (
          <>
            <input
              aria-label="状态码"
              placeholder="HTTP 状态码或 5xx"
              value={form.status}
              onChange={(e) => update({ ...form, status: e.target.value })}
            />
          </>
        ) : (
          kind && (
            <select
              aria-label="级别"
              value={form.level}
              onChange={(e) => update({ ...form, level: e.target.value })}
            >
              <option value="">全部级别</option>
              {'debug info notice warn warning err error crit critical fatal panic alert emerg'
                .split(' ')
                .map((k) => (
                  <option key={k}>{k}</option>
                ))}
            </select>
          )
        )}
        <button className="primary">搜索</button>
        <button
          type="button"
          onClick={() => {
            const next = {
              keyword: '',
              kind: '',
              status: '',
              unit: '',
              level: '',
            }
            update(next)
            submit(next)
          }}
        >
          重置
        </button>
      </form>
      {warning && <p role="alert">{warning}</p>}
      <section className="ops-panel">
        <div className="ops-row">
          <h2>日志分布 · 已加载</h2>
          <small>
            北京时间 {local(query.start).replace('T', ' ')} –{' '}
            {local(query.end).replace('T', ' ')}
          </small>
        </div>
        <div className="ops-hist">
          {counts.map((n, i) => (
            <div
              key={i}
              title={
                clock(new Date(start + (width * i) / 60).toISOString()) +
                ' · ' +
                n +
                ' 条'
              }
              style={{ height: (n / Math.max(...counts, 1)) * 100 + '%' }}
            />
          ))}
        </div>
      </section>
      <section className="ops-panel">
        <div className="ops-row">
          <h2>搜索结果 {rows.length} 条</h2>
          <small>最新优先 ↓ 点击展开详情</small>
        </div>
        <div className="ops-line ops-head">
          <span>时间</span>
          <span>来源</span>
          <span>状态 / 级别</span>
          <span>日志正文</span>
        </div>
        {rows.map((r) => (
          <details key={r.id}>
            <summary className="ops-line">
              <code>
                {clock(r.time)}.{r.time.match(/\.(\d{3})/)?.[1] ?? '000'}
              </code>
              <span>{sources[r.kind]}</span>
              <b
                className={
                  /^(5|err|crit|panic|fatal)/.test(r.status || r.level || '')
                    ? 'down'
                    : 'up'
                }
              >
                {r.status || r.level || '—'}
              </b>
              <span>
                <Highlight text={r.text} word={query.keyword} />
              </span>
              <span>⌄</span>
            </summary>
            <small>
              {r.time} {r.unit}
            </small>
            <pre>
              <Highlight text={r.text} word={query.keyword} />
            </pre>
          </details>
        ))}
        {error ? (
          <p>
            {error} <button onClick={() => set({ ...query })}>重试</button>
          </p>
        ) : !data ? (
          <p>正在查询…</p>
        ) : data.nextCursor ? (
          <button
            onClick={() => {
              save(rows)
              set({ ...query, cursor: data.nextCursor! })
            }}
          >
            {data.items.length ? '加载更早记录' : '继续搜索'}
          </button>
        ) : !rows.length ? (
          <p>没有匹配的日志</p>
        ) : (
          <p>已加载全部匹配记录</p>
        )}
      </section>
    </>
  )
}
