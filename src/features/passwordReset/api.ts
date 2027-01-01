import { useEffect, useState } from 'react'
import { useTokenStore } from '@/store/auth'
export type RecordInfo = { issue_id: string; state: string; expires_at: string; next_issue_at: string }
export type Target = {
  found: boolean
  target_id: string
  email_hint: string
  username_hint: string
  eligible: boolean
  latest?: RecordInfo
  proof: string
  proof_until: string
}
export class ResetError extends Error {
  constructor(
    readonly reason: string,
    readonly delay = 0,
  ) {
    super(reason)
  }
}
const errors: Record<string, string> = {
  PASSWORD_LENGTH: '密码长度应为 8 至 72 字节。',
  PASSWORD_MISMATCH: '两次输入的密码不一致。',
  PASSWORD_UNCHANGED: '新密码不能与原密码相同。',
  INVALID_INPUT: '请核对输入的信息。',
  ACCOUNT_CONFLICT: '当前登录身份不匹配，请在独立的无痕窗口打开原链接。',
  LINK_INVALID: '链接无效或已过期，请联系管理员。',
  LOGIN_REQUIRED: '登录状态已失效，请重新登录。',
  DENIED: '无权操作此账号。',
  STALE_TARGET: '账号或重置记录已变化，请重新查询。',
  REAUTH_FAILED: '管理员密码验证失败，请重新输入。',
  ALREADY_USED: '密码已重置，无法撤回，请核查账号状态。',
  UNAVAILABLE: '服务暂不可用，请稍后重试。',
}
export function explain(e: unknown, unknownMessage: string) {
  if (e instanceof ResetError) {
    if (e.reason === 'RATE_LIMITED') return '操作频繁，请在 ' + e.delay + ' 秒后重试。'
    return errors[e.reason] ?? unknownMessage
  }
  return unknownMessage
}
export async function post<T>(
  op: string,
  data: object,
  access: string | null,
  signal?: AbortSignal,
): Promise<T> {
  const prefix = op === 'inspect' || op === 'complete' ? '' : 'admin/'
  const res = await fetch('/api/v1/' + prefix + 'password-reset/' + op, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: 'Bearer ' + access } : {}) },
    body: JSON.stringify(data),
    signal: signal ?? AbortSignal.timeout(12000),
  })
  const body = await res.json()
  if (!res.ok || body?.code !== 0 || !body.data)
    throw new ResetError(body?.reason ?? 'RESULT_UNKNOWN', body?.retry_after)
  return body.data
}
export function useResetAccess() {
  const access = useTokenStore((s) => (s.userId === 1 ? s.accessToken : null))
  const [state, setState] = useState<{ access: string; enabled: boolean; error: boolean }>()
  useEffect(() => {
    if (!access) return
    const c = new AbortController()
    post<{ enabled: boolean }>(
      'access',
      {},
      access,
      AbortSignal.any([c.signal, AbortSignal.timeout(10000)]),
    ).then(
      (r) => {
        if (!c.signal.aborted) setState({ access, enabled: r.enabled === true, error: false })
      },
      () => {
        if (!c.signal.aborted) setState({ access, enabled: false, error: true })
      },
    )
    return () => c.abort()
  }, [access])
  const ready = !!access && state?.access === access
  return { enabled: ready && !!state?.enabled, pending: !!access && !ready, error: ready && state?.error }
}
