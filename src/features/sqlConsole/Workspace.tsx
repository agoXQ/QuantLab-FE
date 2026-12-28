import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { Icon } from './Icon'
import {
  type Client,
  type Operation,
  type Preview,
  type Query,
  SqlError,
  type Session,
  type Table,
  type Target,
  message,
} from './api'
import { Tree, Badge } from './Tree'
import { History, Review, Receipt } from './Operations'
import { quote, select, verification } from './schema'
import { Editor, type Tab, blank, draft, withSql } from './Editor'
import { Results } from './Results'
import './console.css'

type ReceiptData = Pick<
  Operation,
  'operationId' | 'state' | 'action' | 'targetId' | 'schema' | 'table' | 'affected' | 'reason'
>
type Pending = { pending: ReceiptData[]; record: (op: ReceiptData) => void }
function sameTable(op: ReceiptData, target: Target, table?: Table) {
  return op.targetId === target.targetId && op.schema === table?.schema && op.table === table?.table
}

type Props = { session: Session; request: Client }
export default function Workspace({ session, request }: Props) {
  // Replacing a tab or changing databases must not dismiss an uncertain write.
  const [pending, setPending] = useState<ReceiptData[]>([])
  function record(op: ReceiptData) {
    setPending((old) => {
      const prior = old.find((p) => p.operationId === op.operationId)
      const remaining = old.filter((p) => p.operationId !== op.operationId)
      return ['UNKNOWN', 'EXECUTING', 'PREVIEWED'].includes(op.state)
        ? [...remaining, { ...prior, ...op }]
        : remaining
    })
  }
  const [target, choose] = useState(session.targets?.[0])
  if (!target)
    return (
      <main className="admin-shell">
        <div className="admin-inner">
          <Link to="/admin">返回管理后台</Link>
          <h1>暂无可用数据库</h1>
        </div>
      </main>
    )
  return (
    <Database
      key={target.targetId}
      session={session}
      request={request}
      target={target}
      choose={choose}
      pending={pending}
      record={record}
    />
  )
}

function Database({
  session,
  request,
  target,
  choose,
  pending,
  record,
}: Props & Pending & { target: Target; choose: (t: Target) => void }) {
  const [catalog, setCatalog] = useState<{ target: Target; tables: Table[] }>()
  const [failure, fail] = useState('')
  const [load, refresh] = useState(0)
  const [tabs, setTabs] = useState<Tab[]>([blank(1)])
  const [selected, activate] = useState(1)
  const next = useRef(1)
  const tab = tabs.find((t) => t.id === selected)!
  const [drawer, open] = useState(false)
  const [zoom, maximize] = useState('')
  const editorRef = useRef<ReactCodeMirrorRef>(null)
  const [result, show] = useState<Query>()
  const [error, showError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestRef = useRef<AbortController | null>(null)
  const [notice, notify] = useState('')
  const canWrite =
    session.role === 'admin' &&
    target.writeEnabled &&
    !!catalog?.target.writeEnabled &&
    !!catalog.tables.some((t) => t.actions.some((a) => a !== 'SELECT'))

  const [preview, showPreview] = useState<Preview>()
  const [receipt, showReceipt] = useState<ReceiptData>()
  const [history, showHistory] = useState(false)
  const [checkSql, setCheckSql] = useState('')
  const confirmation = useRef<Preview | undefined>(undefined)
  const [locked, lock] = useState(false)
  const unresolved = pending.find((op) => sameTable(op, target, tab.table))
  function discard() {
    const pending = confirmation.current
    confirmation.current = undefined
    if (pending) void request('cancel', { operationId: pending.operationId }).catch(() => {})
  }
  function cancel() {
    discard()
    showPreview(undefined)
  }
  useLayoutEffect(() => () => discard(), [request])
  async function review(body: { targetId: string; sql: string }, c: AbortController) {
    if (!canWrite || unresolved) return
    const item = await request('preview', body, c.signal)
    if (c !== requestRef.current) {
      if (item.state === 'PREVIEWED')
        void request('cancel', { operationId: item.operationId }).catch(() => {})
      return
    }
    const table = catalog?.tables.find((t) => t.schema === item.schema && t.table === item.table)
    if (
      !table ||
      item.target.targetId !== target.targetId ||
      item.target.database !== target.database ||
      item.target.env !== target.env ||
      !item.target.writeEnabled ||
      !table.actions.includes(item.action)
    )
      throw new SqlError('PREVIEW_STALE')
    if (pending.some((op) => sameTable(op, target, table))) {
      if (item.state === 'PREVIEWED')
        void request('cancel', { operationId: item.operationId }).catch(() => {})
      throw new SqlError('PENDING')
    }
    if (item.state === 'NO_CHANGE' && item.affected === 0) {
      showReceipt({
        operationId: item.operationId,
        action: item.action,
        state: item.state,
        targetId: body.targetId,
        affected: 0,
        schema: item.schema,
        table: item.table,
      })
      return
    }
    if (
      item.state !== 'PREVIEWED' ||
      !item.confirmation ||
      !item.operationId ||
      !item.expiresAt ||
      !(Date.parse(item.expiresAt) > Date.now()) ||
      item.affected < 1 ||
      item.affected > 100 ||
      item.changes?.length !== item.affected
    )
      throw new SqlError('PREVIEW_STALE')
    if (table !== tab.table)
      setTabs((old) => old.map((t) => (t.id === tab.id ? withSql({ ...tab, table }, body.sql) : t)))
    confirmation.current = item
    showPreview(item)
  }
  async function confirm() {
    const pending = confirmation.current
    if (!pending || pending !== preview || !pending.confirmation || requestRef.current) return
    if (!(Date.parse(pending.expiresAt!) > Date.now())) {
      cancel()
      showError('预览已过期，请重新预览')
      return
    }
    const {
      operationId,
      target: { targetId },
      confirmation: credential,
      action,
      schema,
      table,
    } = pending
    const sql = draft(tab)
    if (!tab.table || tab.table.schema !== schema || tab.table.table !== table || !canWrite || !tab.write) {
      cancel()
      return
    }
    const verify = verification(tab.table, pending.changes)
    confirmation.current = undefined
    showPreview(undefined)
    setCheckSql(verify)
    // Consume the credential before dispatch. A lost response may hide a committed transaction.
    const c = (requestRef.current = new AbortController())
    lock(true)
    setBusy(true)
    const unknown = { operationId, action, targetId, schema, table, state: 'UNKNOWN' }
    try {
      const op = await request('confirm', { targetId, operationId, confirmation: credential, sql }, c.signal)
      if (
        op.operationId !== operationId ||
        op.action !== action ||
        op.targetId !== targetId ||
        ![
          'EXECUTING',
          'UNKNOWN',
          'COMMITTED',
          'NOT_COMMITTED',
          'CANCELLED',
          'REJECTED',
          'EXPIRED',
          'FAILED',
          'DENIED',
        ].includes(op.state)
      )
        throw new Error()
      if (!c.signal.aborted) {
        const resolved = { ...unknown, ...op }
        record(resolved)
        showReceipt(resolved)
      }
    } catch (e) {
      if (c.signal.aborted) return
      if (
        e instanceof SqlError &&
        e.status === 409 &&
        ['PREVIEW_STALE', 'EXPIRED', 'CONSTRAINT', 'BUSY'].includes(e.reason)
      )
        showError(e.message)
      else {
        // A failed audit read can follow a committed write. Keep the original ID until verified.
        record(unknown)
        showReceipt(unknown)
      }
    } finally {
      if (requestRef.current === c) {
        requestRef.current = null
        lock(false)
        setBusy(false)
      }
    }
  }
  function resolved(op: Operation) {
    record(op)
    if (op.operationId === receipt?.operationId && op.targetId === target.targetId) showReceipt(op)
  }
  async function check() {
    if (requestRef.current || !receipt) return
    const c = (requestRef.current = new AbortController())
    lock(true)
    try {
      const op = await request('status', { operationId: receipt.operationId, resolvePending: true }, c.signal)
      if (!c.signal.aborted && op.operationId === receipt.operationId) resolved(op)
    } catch (e) {
      if (!c.signal.aborted) notify(message(e))
    } finally {
      if (requestRef.current === c) {
        requestRef.current = null
        lock(false)
      }
    }
  }
  function verify() {
    if (!checkSql || locked) return
    change({ ...tab, read: checkSql, write: false })
    void run(checkSql, false)
  }

  const workspace = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => notify(''), 2400)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    const c = new AbortController()
    queueMicrotask(async () => {
      if (c.signal.aborted) return
      try {
        const data = await request('catalog', { targetId: target.targetId }, c.signal)
        if (c.signal.aborted) return
        if (data.target.targetId !== target.targetId) throw new Error()
        const tables = (data.tables ?? []).map((t) => ({
          ...t,
          primaryKey: t.primaryKey ?? [],
          actions: t.actions ?? [],
        }))
        setCatalog({ ...data, tables })
        setTabs((old) => old.map((t) => ({ ...t, table: tables[0] })))
      } catch (e) {
        if (!c.signal.aborted) fail(message(e))
      }
    })
    return () => c.abort()
  }, [request, target, load])
  useLayoutEffect(() => () => requestRef.current?.abort(), [])
  function clear() {
    requestRef.current?.abort()
    requestRef.current = null
    setBusy(false)
    cancel()
    showReceipt(undefined)
    setCheckSql('')
    show(undefined)
    showError('')
  }
  function change(next: Tab) {
    clear()
    setTabs((old) => old.map((t) => (t.id === next.id ? next : t)))
  }
  function create(t = tab.table, sql = '') {
    const id = ++next.current
    clear()
    setTabs((old) => [...old, blank(id, t, sql)])
    activate(id)
    open(false)
    maximize('')
  }
  function remove(id: number) {
    if (selected === id) clear()
    const rows = tabs.filter((t) => t.id !== id)
    if (!rows.length) rows.push(blank(++next.current, tab.table))
    if (selected === id) activate(rows[0].id)
    setTabs(rows)
  }
  function insert(name: string) {
    open(false)
    const view = editorRef.current?.view
    if (!view) return
    view.dispatch(view.state.replaceSelection(quote(name)))
    view.focus()
  }
  function search() {
    open(window.innerWidth <= 880)
    maximize('')
    requestAnimationFrame(() => document.getElementById('filter')?.focus())
  }
  useEffect(() => {
    const hotkey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        open(false)
        maximize('')
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void run()
      }
      if (e.key === '/' && !(e.target as Element)?.closest('input,textarea,[contenteditable]')) {
        e.preventDefault()
        search()
      }
    }
    window.addEventListener('keydown', hotkey)
    return () => window.removeEventListener('keydown', hotkey)
  })
  async function run(sql = draft(tab), write = tab.write) {
    if (write && (!canWrite || !tab.write)) return
    if (write && unresolved) {
      notify('请先在操作记录中核实结果')
      return
    }
    if (requestRef.current || confirmation.current || !sql.trim() || !catalog?.tables.length) return
    clear()
    if (new TextEncoder().encode(sql).length > 16384) {
      showError('SQL 长度不能超过 16 KiB')
      return
    }
    const c = new AbortController()
    requestRef.current = c
    setBusy(true)
    maximize('')
    try {
      const body = { targetId: target.targetId, sql }
      if (write) {
        await review(body, c)
        return
      }
      const data = await request('query', body, c.signal)
      if (requestRef.current !== c) return
      if (
        !data.operationId ||
        !Array.isArray(data.columns) ||
        data.returned !== (data.rows ?? []).length ||
        data.returned > 500 ||
        (data.rows ?? []).some(
          (row) => row.length !== data.columns.length || row.some((v) => v !== null && typeof v !== 'string'),
        )
      )
        throw new Error()
      show({ ...data, rows: data.rows ?? [] })
    } catch (e) {
      if (requestRef.current === c) showError(message(e))
    } finally {
      if (requestRef.current === c) {
        requestRef.current = null
        setBusy(false)
      }
    }
  }
  const toggle = (what: string) => maximize(zoom === what ? '' : what)
  return (
    <div className={'sql-console' + (drawer ? ' open' : '')}>
      <header className="line">
        <div className="line path">
          <Link to="/admin" aria-label="返回管理后台" className="brand line">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <path d="M3 26V15h6v11zM13 26V8h6v18zM23 26V3h6v23z" stroke="none" fill="currentColor" />
              <path d="M3 31h29l-6-6" strokeWidth="3" />
            </svg>
            QuantLab
          </Link>
          <div className="sep" />
          <Link className="desktop muted" to="/admin">
            管理后台
          </Link>
          <Icon name="right" className="desktop" />
          <h1>SQL 控制台</h1>
        </div>
        <div className="line account">
          {zoom && (
            <span className="line desktop">
              <Badge target={target} />
              {target.database}
            </span>
          )}
          <span className="badge">{unresolved ? '待核实' : canWrite ? '读写' : '只读'}</span>
          <button
            className={unresolved ? 'amber' : ''}
            id="history"
            aria-label="操作记录"
            title="操作记录"
            disabled={locked}
            onClick={() => showHistory(true)}
          >
            <Icon name="history" />
            <span className="desktop">操作记录</span>
          </button>
          <div className="sep" />
          <div className="user">
            <span className="avatar">
              <Icon name="shield" />
            </span>
            <span className="role">{session.role === 'admin' ? '数据库管理员' : '只读用户'}</span>
          </div>
        </div>
      </header>
      <div className="layout">
        <div className="mobile dbcrumb">
          <button
            aria-label="切换数据库与浏览表"
            onClick={() => {
              maximize('')
              open(true)
            }}
          >
            <Icon name="sidebar" />
            <span className="cut">{target.database}</span>
            <Icon name="down" />
          </button>
          <Badge target={target} />
        </div>
        <div id="veil" onClick={() => open(false)} />
        <Tree
          targets={session.targets}
          target={target}
          selectTarget={(t) => {
            if (!locked) choose(t)
          }}
          close={() => open(false)}
          selected={tab.table}
          selectTable={(table) => change({ ...tab, table })}
          load={(t) => create(t, select(t))}
          insert={insert}
          tables={catalog?.tables}
          error={failure}
          retry={() => {
            fail('')
            refresh((n) => n + 1)
          }}
          disabled={busy}
          write={canWrite}
        />
        <main ref={workspace} className={'workspace' + (zoom ? ' zoom' : '')}>
          <Editor
            tabs={tabs}
            tab={tab}
            canWrite={canWrite && !unresolved}
            locked={locked}
            busy={busy || locked}
            ready={!!catalog?.tables.length}
            max={zoom === 'edit'}
            selectTab={(id) => {
              clear()
              activate(id)
            }}
            create={() => create()}
            remove={remove}
            change={change}
            run={() => void run()}
            zoom={() => toggle('edit')}
            notify={notify}
            editorRef={editorRef}
          />
          <div
            id="grip"
            title="拖动调整高度，双击恢复"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              e.preventDefault()
            }}
            onDoubleClick={() => workspace.current?.style.removeProperty('--top')}
            onPointerMove={(e) => {
              const node = workspace.current
              if (node && e.currentTarget.hasPointerCapture(e.pointerId)) {
                const y = e.clientY - node.getBoundingClientRect().top - 20
                node.style.setProperty('--top', Math.max(160, Math.min(node.clientHeight - 207, y)) + 'px')
              }
            }}
          />
          <Results
            key={result?.operationId ?? String(busy)}
            busy={busy}
            result={result}
            error={error}
            write={tab.write}
            max={zoom === 'result'}
            zoom={() => toggle('result')}
            notify={notify}
            info={
              receipt && (
                <dl className="details">
                  <dt>操作编号</dt>
                  <dd>{receipt.operationId}</dd>
                  <dt>目标</dt>
                  <dd>
                    {target.database}.{receipt.schema}.{receipt.table}
                  </dd>
                  <dt>操作</dt>
                  <dd>{receipt.action}</dd>
                  <dt>结果</dt>
                  <dd>{receipt.state}</dd>
                </dl>
              )
            }
          >
            {receipt && (
              <Receipt operation={receipt} verify={checkSql ? verify : undefined} resolve={check} />
            )}
          </Results>
        </main>
      </div>
      {preview && <Review data={preview} confirm={confirm} cancel={cancel} />}
      {history && (
        <History
          request={request}
          targets={session.targets}
          resolved={resolved}
          close={() => showHistory(false)}
        />
      )}
      {notice && (
        <div id="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
