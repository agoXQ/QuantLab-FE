import { useEffect, useState } from 'react'
import { useTokenStore } from '@/store/auth'

export type Target = { targetId: string; env: string; database: string; writeEnabled: boolean }
export type Session = { session: string; role: 'admin' | 'reader'; expiresAt: string; targets: Target[] }
export type Column = { name: string; type: string; insertable?: boolean; updatable?: boolean }
export type Table = {
  schema: string
  table: string
  columns: Column[]
  primaryKey: string[]
  actions: string[]
}
export type Cell = string | null
export type Query = {
  operationId: string
  columns: Column[]
  rows: Cell[][]
  returned: number
  truncated: boolean
  elapsedMs: number
}
export type Row = Record<string, Cell>
export type Change = { key: Row; before: Row | null; after: Row | null; generated: string[] }
export type Preview = {
  operationId: string
  state: 'PREVIEWED' | 'NO_CHANGE'
  target: Target
  schema: string
  table: string
  action: string
  affected: number
  changes: Change[]
  confirmation?: string
  expiresAt?: string
}
export type Operation = {
  operationId: string
  actorId: string
  targetId: string
  action: string
  state: string
  createdAt: string
  updatedAt: string
  schema?: string
  table?: string
  affected?: number
  reason?: string
}

type RequestMap = {
  access: [object, { enabled: boolean }]
  open: [object, Session]
  catalog: [{ targetId: string }, { target: Target; tables: Table[] }]
  query: [{ targetId: string; sql: string }, Query]
  preview: [{ targetId: string; sql: string }, Preview]
  confirm: [{ targetId: string; sql: string; operationId: string; confirmation: string }, Operation]
  history: [{ cursor?: string; limit?: number }, { items: Operation[]; nextCursor: string | null }]
  status: [{ operationId: string; resolvePending?: boolean }, Operation]
  cancel: [{ operationId: string }, Operation]
  revoke: [object, { revoked: boolean }]
}
const messages: Record<string, string> = {
  PENDING: '请先在操作记录中核实上次写入',
  INVALID_SQL: 'SQL 语法有误，请检查语句',
  UNSUPPORTED: '不支持该语句，请用单条受支持的 SQL',
  TOO_LARGE: '内容过大，请减少字段或缩小查询范围',
  WRITE_LIMIT: '单次写入最多 100 行，请缩小范围',
  UNSAFE_WRITE: '无法安全预览，请使用有效的筛选条件或走专门维护流程',
  LOGIN_REQUIRED: '登录失效，请重新登录',
  DENIED: '无权访问 SQL 控制台或目标对象',
  AUTH_UNAVAILABLE: '身份验证暂不可用',
  PREVIEW_STALE: '数据已变化，请重新预览',
  EXPIRED: '预览已过期，请重新预览',
  CONSTRAINT: '未提交，数据约束冲突，请修正后重新预览',
  BUSY: '目标忙，请稍后重新预览',
  CAPACITY: '请求过多，请稍后再试',
  TARGET_UNAVAILABLE: '数据库连接失败，请稍后重试',
  AUDIT_UNAVAILABLE: '审计不可用，请恢复后重试',
  TIMEOUT: '执行超时，请缩小范围后重试',
}
export class SqlError extends Error {
  constructor(
    public reason: string,
    public status = 0,
  ) {
    super(Object.hasOwn(messages, reason) ? messages[reason] : 'SQL 控制台暂不可用')
  }
  get auth() {
    return this.status === 401 || this.status === 403 || this.reason === 'AUTH_UNAVAILABLE'
  }
}
export const message = (e: unknown) => (e instanceof SqlError ? e.message : '请求未完成，请检查网络后重试')

// The shared Axios interceptor replays POSTs. No console operation may do this.
export async function post<K extends keyof RequestMap>(
  token: string,
  key: K,
  body: RequestMap[K][0],
  session?: string,
  signal?: AbortSignal,
): Promise<RequestMap[K][1]> {
  const timeout = AbortSignal.timeout(10000)
  const response = await fetch('/api/v1/admin/sql/' + key, {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'strict-origin',
    keepalive: key === 'revoke' || key === 'cancel',
    headers: {
      'Content-Type': 'application/json',
      'X-QuantLab-Control': '1',
      Authorization: 'Bearer ' + token,
      ...(session ? { 'X-SQL-Session': session } : {}),
    },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const env = await response.json().catch(() => null)
  if (!response.ok || env?.code !== 0 || !env?.data) {
    throw new SqlError(
      env?.code === response.status && typeof env.reason === 'string' ? env.reason : '',
      response.status,
    )
  }
  if (response.status === 202 && !['EXECUTING', 'UNKNOWN'].includes(env.data.state)) throw new SqlError('')
  return env.data
}
export type Client = <K extends Exclude<keyof RequestMap, 'access' | 'open' | 'revoke'>>(
  key: K,
  body: RequestMap[K][0],
  signal?: AbortSignal,
) => Promise<RequestMap[K][1]>

export function useSqlAccess() {
  const token = useTokenStore((s) => s.accessToken)
  const [result, set] = useState<{ token: string; enabled: boolean }>()
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const finish = (enabled: boolean) => {
      if (!controller.signal.aborted) set({ token, enabled })
    }
    post(token, 'access', {}, undefined, controller.signal).then(
      (r) => finish(r.enabled === true),
      () => finish(false),
    )
    return () => controller.abort()
  }, [token])
  return {
    enabled: !!token && result?.token === token && result.enabled,
    pending: !!token && result?.token !== token,
  }
}
