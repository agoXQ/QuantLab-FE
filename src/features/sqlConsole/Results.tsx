import { useMemo, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { Zoom } from './Editor'
import type { Query, Cell } from './api'

type Sort = { index: number; dir: number }
const compare = new Intl.Collator('zh-CN', { numeric: true })

// Avoid converting integer or decimal text to a JS Number.
function numeric(a: string, b: string) {
  const [aw, af = ''] = a.replace(/^[+-]/, '').split('.')
  const [bw, bf = ''] = b.replace(/^[+-]/, '').split('.')
  const sign = Number(b.startsWith('-')) - Number(a.startsWith('-'))
  const size = Math.max(af.length, bf.length)
  return (
    sign ||
    (a.startsWith('-') ? -1 : 1) *
      (compare.compare(aw, bw) || af.padEnd(size, '0').localeCompare(bf.padEnd(size, '0')))
  )
}
function sortRows(q: Query, sort?: Sort) {
  if (!sort) return q.rows
  const { index, dir } = sort
  const number = /^(?:int\d?|bigint|smallint|integer|numeric|decimal|real|float\d?|double precision)/i.test(
    q.columns[index].type,
  )
  const simple = /^[+-]?\d+(?:\.\d+)?$/
  return q.rows.slice().sort((a, b) => {
    const x = a[index],
      y = b[index]
    if (x === null || y === null) return dir * (Number(x === null) - Number(y === null))
    return dir * (number && simple.test(x) && simple.test(y) ? numeric(x, y) : compare.compare(x, y))
  })
}
function value(v: Cell) {
  if (v === null) return <em className="muted">NULL</em>
  if (['已完成', '已发布', '运行中', '失败'].includes(v))
    return (
      <span className={'tag ' + (v === '失败' ? 'fail' : v === '运行中' ? 'wait' : '')}>
        <span className="dot" />
        {v}
      </span>
    )
  return v
}
export function Empty({
  title,
  detail,
  children,
  error = false,
}: {
  title: string
  detail?: string
  children?: ReactNode
  error?: boolean
}) {
  return (
    <div className="empty" role="status">
      {error ? <Icon name="alert" className="amber" /> : <Icon name="search" />}
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  )
}

export function Results({
  result,
  busy,
  error,
  write,
  max,
  zoom,
  notify,
  children,
  info,
}: {
  result?: Query
  busy: boolean
  error?: string
  write: boolean
  max: boolean
  zoom: () => void
  notify: (s: string) => void
  children?: ReactNode
  info?: ReactNode
}) {
  const [detail, setDetail] = useState(false)
  const [sort, setSort] = useState<Sort>()
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(10)
  const sorted = useMemo(() => (result ? sortRows(result, sort) : []), [result, sort])
  const n = Math.ceil(sorted.length / size),
    start = page * size
  const first = Math.max(0, Math.min(page - 2, n - 5))
  async function copy() {
    if (!result) return
    const text = [result.columns.map((c) => c.name), ...sorted]
      .map((row) => row.map((v) => v ?? 'NULL').join('\t'))
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制 ' + sorted.length + ' 行')
    } catch {
      notify('无法访问剪贴板，请手动选中结果复制')
    }
  }
  return (
    <section id="resultpanel" className={'panel' + (max ? ' max' : '')} aria-label="运行结果">
      <div className="panelbar between">
        <div className="tabs">
          <button className={!detail ? 'on' : ''} onClick={() => setDetail(false)}>
            <Icon name="grid" />
            查询结果
          </button>
          <button className={detail ? 'on' : ''} onClick={() => setDetail(true)}>
            <Icon name="terminal" />
            执行信息
          </button>
        </div>
        <div className="cluster">
          <div id="info" className="line" aria-live="polite">
            {result && (
              <>
                <span className="line green">
                  <Icon name="ok" />
                  <span className="success">查询成功</span>
                </span>
                <span className="line">
                  <Icon name="time" />
                  {result.elapsedMs} ms
                </span>
              </>
            )}
          </div>
          <div className="sep" />
          <button
            className="icon"
            aria-label="复制查询结果"
            title="复制查询结果"
            disabled={detail || !sorted.length}
            onClick={copy}
          >
            <Icon name="copy" />
          </button>
          <Zoom label="结果" max={max} onClick={zoom} />
        </div>
      </div>
      <div id="body" key={start}>
        {busy ? (
          <Empty title="正在执行…" />
        ) : error ? (
          <Empty title={error} error />
        ) : detail && (info || result) ? (
          info || (
            <dl className="details">
              <dt>操作编号</dt>
              <dd>{result?.operationId}</dd>
              <dt>已返回</dt>
              <dd>
                {sorted.length} 行{result?.truncated ? '，已截断' : ''}
              </dd>
              <dt>耗时</dt>
              <dd>{result?.elapsedMs} ms</dd>
            </dl>
          )
        ) : (
          children ||
          (!result ? (
            <Empty
              title={write ? '等待预览' : '等待执行'}
              detail={write ? '点击「预览变更」核对数据，确认后才会写入。' : '输入 SQL 或选择一条示例。'}
            />
          ) : !sorted.length ? (
            <Empty title="查询返回 0 行" detail="可调整筛选条件后再次运行。" />
          ) : (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  {result.columns.map((c, i) => (
                    <th
                      key={i}
                      aria-sort={sort?.index === i ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}
                    >
                      <button
                        onClick={() => {
                          setPage(0)
                          setSort({ index: i, dir: sort?.index === i ? -sort.dir : 1 })
                        }}
                      >
                        {c.name}
                        {<Icon name={sort?.index !== i ? 'sort' : sort.dir < 0 ? 'down' : 'up'} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.slice(start, start + size).map((row, i) => (
                  <tr key={i}>
                    <td>{start + i + 1}</td>
                    {row.map((v, j) => (
                      <td
                        key={j}
                        className={
                          result.columns[j].name === 'id'
                            ? 'id'
                            : /int|numeric|decimal/i.test(result.columns[j].type)
                              ? 'numeric'
                              : ''
                        }
                      >
                        {value(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ))
        )}
      </div>
      {!detail && result && sorted.length > 0 && (
        <div className="between" id="pager">
          <span
            className={result.truncated ? 'amber' : ''}
            title={result.truncated ? '结果已截断，请缩小范围' : ''}
          >
            {result.truncated ? '仅显示前 500 行' : '已返回 ' + sorted.length + ' 行'}
          </span>
          <div className="cluster">
            <select
              aria-label="每页行数"
              value={size}
              onChange={(e) => {
                setPage(0)
                setSize(Number(e.target.value))
              }}
            >
              {[10, 20, 50].map((i) => (
                <option value={i} key={i}>
                  {i} 行 / 页
                </option>
              ))}
            </select>
            <button aria-label="上一页" disabled={!page} onClick={() => setPage(page - 1)}>
              <Icon name="left" />
            </button>
            {Array.from({ length: Math.min(n, 5) }, (_, i) => first + i).map((i) => (
              <button
                key={i}
                aria-current={i === page ? 'page' : undefined}
                className={i === page ? 'on' : ''}
                onClick={() => setPage(i)}
              >
                {i + 1}
              </button>
            ))}
            <button aria-label="下一页" disabled={page + 1 === n} onClick={() => setPage(page + 1)}>
              <Icon name="right" />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
