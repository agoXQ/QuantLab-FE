import '@/pages/admin.css'
import Workspace from './Workspace'
import { useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTokenStore } from '@/store/auth'
import { message, post, SqlError, type Client, type Session } from './api'

type Active = { session: Session; request: Client }

export default function ConsolePage() {
  const token = useTokenStore((s) => s.accessToken)
  const user = useTokenStore((s) => s.userId)
  const [active, setActive] = useState<Active>()
  const [error, setError] = useState('')
  const [generation, restart] = useState(0)
  useLayoutEffect(() => {
    setError('')
    if (!token || !user) return
    let stopped = false
    let session: Session | undefined
    let timeout: number | undefined
    const controller = new AbortController()
    const revoke = (s: Session) => {
      void post(token, 'revoke', {}, s.session).catch(() => {})
    }
    const stop = (reason = '') => {
      if (stopped) return
      stopped = true
      clearTimeout(timeout)
      controller.abort()
      if (session) revoke(session)
      setActive(undefined)
      setError(reason)
    }
    const request: Client = async (key, body, signal) => {
      if (!session || (stopped && key !== 'cancel')) throw new SqlError('LOGIN_REQUIRED')
      try {
        return await post(
          token,
          key,
          body,
          session.session,
          key === 'cancel'
            ? undefined
            : signal
              ? AbortSignal.any([controller.signal, signal])
              : controller.signal,
        )
      } catch (e) {
        if (e instanceof SqlError && e.auth)
          stop(e.message + (key === 'confirm' ? '，请重新登录后在操作记录核实结果' : ''))
        throw e
      }
    }
    const open = async () => {
      try {
        if (stopped) return
        const access = await post(token, 'access', {}, undefined, controller.signal)
        if (stopped) return
        if (access.enabled !== true) throw new SqlError('DENIED', 403)
        const opened = await post(token, 'open', {})
        if (stopped) {
          revoke(opened)
          return
        }
        session = opened
        const remaining = Date.parse(session.expiresAt) - Date.now()
        if (!session.session || !(remaining > 0)) throw new SqlError('LOGIN_REQUIRED')
        timeout = window.setTimeout(() => stop('工作会话已过期，请重新验证权限'), remaining)
        setActive({ session, request })
      } catch (e) {
        stop(message(e))
      }
    }
    const hidden = () => stop('页面已关闭')
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) restart((n) => n + 1)
    }
    const storage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== 'quantlab-auth') return
      stop('登录状态已变更，请重新验证权限')
      void useTokenStore.persist.rehydrate()
    }
    window.addEventListener('storage', storage)
    window.addEventListener('pagehide', hidden)
    window.addEventListener('pageshow', shown)
    queueMicrotask(open)
    return () => {
      window.removeEventListener('storage', storage)
      window.removeEventListener('pagehide', hidden)
      window.removeEventListener('pageshow', shown)
      stop()
    }
  }, [token, user, generation])
  if (active) return <Workspace {...active} />
  return (
    <main className="admin-shell">
      <div className="admin-inner">
        <Link to="/admin">返回管理后台</Link>
        <h1>SQL 控制台</h1>
        <p>{error || '正在验证访问权限…'}</p>
        {error && (
          <button
            onClick={() => {
              setError('')
              restart((n) => n + 1)
            }}
          >
            重新验证权限
          </button>
        )}
      </div>
    </main>
  )
}
