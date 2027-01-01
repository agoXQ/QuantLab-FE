import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { useTokenStore } from '@/store/auth'
import { explain, post, ResetError } from './api'
import './reset.css'
const root = createRoot(document.getElementById('root')!)
const invalid = '链接无效或已过期。请从原消息重新打开，或联系管理员。'
const unknown = '结果尚未确认。请先用新密码尝试登录，仍无法登录时请联系管理员。'
// This entry intentionally bypasses App and its cross-tab session listener.
// Read the current persisted generation again before submitting or logging out.
function currentAccess(): string | null {
  const raw = localStorage.getItem('quantlab-auth')
  const current = raw && JSON.parse(raw)?.state?.accessToken
  return typeof current === 'string' && current ? current : null
}
export function mount(secret: string) {
  let identity: string | null
  try {
    identity = currentAccess()
  } catch {
    secret = ''
    identity = null
  }
  function Reset() {
    const [hint, setHint] = useState(''),
      [msg, say] = useState(''),
      [done, finish] = useState(false),
      [busy, setBusy] = useState(false),
      [first, a] = useState(''),
      [second, b] = useState('')
    function stop(message: string) {
      secret = ''
      setHint('')
      say(message)
      a('')
      b('')
    }
    useEffect(() => {
      const clear = () => stop(invalid)
      const change = (e: StorageEvent) => {
        if (!e.key || e.key === 'quantlab-auth') clear()
      }
      window.addEventListener('pagehide', clear)
      window.addEventListener('storage', change)
      if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) clear()
      else
        post<{ username_hint: string }>('inspect', { token: secret }, identity)
          .then((data) => {
            if (secret) setHint(data.username_hint)
          })
          .catch((e) =>
            stop(
              e instanceof ResetError && e.reason === 'LOGIN_REQUIRED'
                ? '请在独立的无痕窗口打开原链接。'
                : explain(e, '暂时无法核验，请稍后重新打开原链接。'),
            ),
          )
      return () => {
        secret = ''
        window.removeEventListener('pagehide', clear)
        window.removeEventListener('storage', change)
      }
    }, [])
    async function submit() {
      if (busy || !secret) return
      if (first !== second) return say('两次输入的密码不一致。')
      const len = new TextEncoder().encode(first).length
      if (len < 8 || len > 72) return say('密码长度应为 8 至 72 字节。')
      try {
        if (currentAccess() !== identity) return stop(invalid)
      } catch {
        return stop(invalid)
      }
      setBusy(true)
      say('')
      try {
        const res = await post<{ completed: boolean }>(
          'complete',
          { token: secret, password: first, confirmation: second },
          identity,
        )
        if (!secret) return
        if (res.completed !== true) throw new Error()
        stop('密码已重置，请使用新密码重新登录。')
        finish(true)
        if (identity && identity === currentAccess()) useTokenStore.getState().logout()
      } catch (e) {
        if (!secret) return
        const text = explain(e, unknown)
        if (
          e instanceof ResetError &&
          [
            'PASSWORD_UNCHANGED',
            'PASSWORD_LENGTH',
            'PASSWORD_MISMATCH',
            'UNAVAILABLE',
            'RATE_LIMITED',
          ].includes(e.reason)
        ) {
          say(text)
          a('')
          b('')
        } else stop(text)
      } finally {
        setBusy(false)
      }
    }
    return (
      <main className="reset-page">
        <section className="reset-box">
          <strong className="reset-brand">QuantLab</strong>
          <h1>{done ? '密码已更新' : '重置密码'}</h1>
          {hint ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
            >
              <p>账号 {hint} · 新密码需为 8 至 72 字节，请勿与原密码相同。</p>
              <label>
                新密码
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={first}
                  onChange={(e) => a(e.target.value)}
                />
              </label>
              <label>
                确认新密码
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={second}
                  onChange={(e) => b(e.target.value)}
                />
              </label>
              <button disabled={busy}>{busy ? '提交中…' : '确认重置'}</button>
            </form>
          ) : (
            !msg && <p>正在核验链接…</p>
          )}
          {msg && <p role="status">{msg}</p>}
          <a href="/login">返回登录 →</a>
        </section>
      </main>
    )
  }
  root.render(<Reset />)
}
