import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { Badge } from './Tree'
import type { Client, Operation, Preview, Cell, Target } from './api'
import { message, SqlError } from './api'
import { Empty } from './Results'

function Modal({
  title,
  children,
  actions,
  close,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <div className="head between">
        <h2>{title}</h2>
        <button aria-label="关闭" className="icon" onClick={close}>
          <Icon name="x" />
        </button>
      </div>
      <div id="content">{children}</div>
      <footer className="line">
        <button className="btn" onClick={close}>
          {actions ? '取消' : '关闭'}
        </button>
        {actions}
      </footer>
    </dialog>
  )
}

function cell(value: Cell | undefined) {
  if (value === undefined) return '—'
  if (value === null) return <em>NULL</em>
  return value === '' ? <em>空字符串</em> : value
}
export function Review({
  data,
  confirm,
  cancel,
}: {
  data: Preview
  confirm: () => void
  cancel: () => void
}) {
  const deadline = Date.parse(data.expiresAt!)
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const del = data.action === 'DELETE'
  return (
    <Modal
      title="预览变更"
      close={cancel}
      actions={
        <button className="primary write" disabled={!(deadline > now)} onClick={confirm}>
          确认写入
        </button>
      }
    >
      <div className="line target">
        <Badge target={data.target} />
        <code>
          {data.target.database}.{data.schema}.{data.table}
        </code>
      </div>
      <div className="between">
        <span className="line">
          <b className={del ? 'red' : 'amber'}>{data.action}</b>预计影响 <strong>{data.affected} 行</strong>
        </span>
        <span className="muted small">尚未写入</span>
      </div>
      {data.changes.map(({ key, before, after, generated }, i) => {
        const keys = Array.from(
          new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {}), ...(generated ?? [])]),
        )
        return (
          <div className="diffbox" key={i}>
            <div className="pk">
              {Object.entries(key ?? {}).map(([k, v]) => (
                <span key={k}>
                  {k} = {cell(v)}{' '}
                </span>
              ))}
              {Object.keys(key ?? {}).length === 0 && '新增记录 ' + (i + 1)}
            </div>
            <div className="diff">
              <small>字段</small>
              <small>变更前</small>
              <span />
              <small>变更后</small>
            </div>
            {keys
              .filter((k) => !before || !after || before[k] !== after[k])
              .map((k) => (
                <div key={k} className="diff">
                  <code>{k}</code>
                  <del>{cell(before?.[k])}</del>
                  <Icon name="arrow" />
                  <ins>{generated?.includes(k) ? '待生成' : cell(after?.[k])}</ins>
                </div>
              ))}
          </div>
        )
      })}
      <p className="notice">
        <Icon name="alert" />
        {deadline > now
          ? (del ? '删除后无法撤销。' : '提交后无法在控制台撤销。') +
            '请核对目标库表与变更内容，' +
            Math.ceil((deadline - now) / 1000) +
            ' 秒后过期。'
          : '预览已过期，请取消并重新预览。'}
      </p>
    </Modal>
  )
}
const labels: Record<string, string> = {
  PREVIEWED: '已预览',
  COMMITTED: '已提交',
  NOT_COMMITTED: '未提交',
  SUCCEEDED: '查询成功',
  FAILED: '失败',
  DENIED: '已拒绝',
  CANCELLED: '已取消',
  REJECTED: '已拒绝',
  EXPIRED: '已过期',
  NO_CHANGE: '无变更',
  EXECUTING: '处理中',
  UNKNOWN: '结果待核实',
}
export const label = (state: string) => (Object.hasOwn(labels, state) ? labels[state] : '结果待核实')
const pending = (state: string) => ['UNKNOWN', 'EXECUTING', 'PREVIEWED'].includes(state)
export function Receipt({
  operation,
  verify,
  resolve,
}: {
  operation: Pick<Operation, 'operationId' | 'state' | 'affected' | 'reason'>
  verify?: () => void
  resolve: () => void
}) {
  const { state, operationId, affected, reason } = operation
  const check = pending(state)
  const committed = state === 'COMMITTED'
  return (
    <Empty
      title={check ? '结果待核实' : label(state) + (affected != null ? ' · ' + affected + ' 行' : '')}
      detail={operationId}
      error={check || (!committed && state !== 'NO_CHANGE')}
    >
      {check ? (
        <>
          <p>请按操作编号核实结果，切勿重复提交。</p>
          <button className="btn" onClick={resolve}>
            核实结果
          </button>
        </>
      ) : committed ? (
        verify ? (
          <button className="btn" onClick={verify}>
            查询验证
          </button>
        ) : (
          <p>请按实际主键手动查询验证。</p>
        )
      ) : (
        <p>
          {reason
            ? new SqlError(reason).message
            : state === 'NO_CHANGE'
              ? '未命中记录，没有写入。'
              : '请检查输入并重新预览。'}
        </p>
      )}
    </Empty>
  )
}

export function History({
  request,
  targets,
  close,
  resolved,
}: {
  request: Client
  targets: Target[]
  close: () => void
  resolved: (op: Operation) => void
}) {
  const [items, setItems] = useState<Operation[]>([])
  const [cursor, next] = useState<string | null>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const controller = useRef<AbortController | null>(null)
  async function list(token?: string) {
    if (controller.current) return
    const c = (controller.current = new AbortController())
    wait(true)
    fail('')
    try {
      const data = await request('history', token ? { cursor: token } : {}, c.signal)
      if (c.signal.aborted) return
      setItems((prev) => (token ? [...prev, ...(data.items ?? [])] : (data.items ?? [])))
      next(data.nextCursor)
    } catch (e) {
      if (!c.signal.aborted) fail(message(e))
    } finally {
      if (controller.current === c) {
        controller.current = null
        wait(false)
      }
    }
  }
  useEffect(() => {
    void list()
    return () => {
      controller.current?.abort()
      controller.current = null
    }
  }, [])
  async function check(operationId: string, resolvePending: boolean) {
    if (controller.current) return
    const c = (controller.current = new AbortController())
    wait(true)
    fail('')
    try {
      const op = await request(
        'status',
        resolvePending ? { operationId, resolvePending: true } : { operationId },
        c.signal,
      )
      if (c.signal.aborted || op.operationId !== operationId) return
      setItems((old) => old.map((v) => (v.operationId === operationId ? op : v)))
      resolved(op)
    } catch (e) {
      if (!c.signal.aborted) {
        setItems((old) => old.filter((v) => v.operationId !== operationId))
        fail(message(e))
      }
    } finally {
      if (controller.current === c) {
        controller.current = null
        wait(false)
      }
    }
  }
  return (
    <Modal title="操作记录" close={close}>
      <p className="muted">
        仅显示本人当前有权查看的操作。发送确认后未收到答复时，请核实原编号，避免重复写入。
      </p>
      {items.map((op) => {
        const target = targets.find((t) => t.targetId === op.targetId)
        return (
          <div className="log" key={op.operationId}>
            <div className="between">
              <strong>
                {op.action} {op.schema && op.schema + '.'}
                {op.table}
              </strong>
              <b
                className={
                  pending(op.state)
                    ? 'amber'
                    : op.state === 'COMMITTED' || op.state === 'SUCCEEDED'
                      ? 'green'
                      : ''
                }
              >
                {label(op.state)}
                {op.affected != null ? ' · ' + op.affected + ' 行' : ''}
              </b>
            </div>
            <span>
              {target?.env} {target?.database ?? op.targetId} · 用户 {op.actorId} ·{' '}
              {new Date(op.updatedAt).toLocaleString('zh-CN')}
            </span>
            <code>{op.operationId}</code>
            {pending(op.state) && (
              <div className="line">
                <button className="btn" disabled={busy} onClick={() => check(op.operationId, false)}>
                  查看状态
                </button>
                {['INSERT', 'UPDATE', 'DELETE'].includes(op.action) && (
                  <button className="btn" disabled={busy} onClick={() => check(op.operationId, true)}>
                    已发送确认，核实结果
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      {busy ? (
        <p>加载中…</p>
      ) : error ? (
        <p>
          {error}
          <button onClick={() => list()}>重试</button>
        </p>
      ) : cursor ? (
        <button onClick={() => list(cursor)}>更多记录</button>
      ) : !items.length ? (
        <p>暂无操作记录</p>
      ) : null}
    </Modal>
  )
}
