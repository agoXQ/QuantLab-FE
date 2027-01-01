import { useEffect, useRef, useState } from 'react'
import { useTokenStore } from '@/store/auth'
import { post, explain, ResetError, type RecordInfo, type Target } from './api'
import './reset.css'
const states: Record<string, string> = {
  PENDING: '待使用',
  USED: '已使用',
  REVOKED: '已撤销',
  EXPIRED: '已过期',
  INVALIDATED: '已失效',
}
const unknown = '结果尚未确认，请先查询最近记录，不要重复提交。'
export default function ResetAdmin() {
  const access = useTokenStore((s) => s.accessToken)
  const [email, setEmail] = useState(''),
    [target, setTarget] = useState<Target>(),
    [busy, setBusy] = useState(false),
    [message, say] = useState(''),
    [method, choose] = useState(''),
    [checked, check] = useState(false),
    [password, enter] = useState('')
  const [link, show] = useState(''),
    [now, tick] = useState(Date.now())
  const seq = useRef(0)
  const [copying, setCopying] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  function clear() {
    seq.current++
    enter('')
    show('')
    setTarget(undefined)
    choose('')
    check(false)
    setBusy(false)
    say('')
  }
  useEffect(() => {
    function reset() {
      clear()
      setEmail('')
    }
    function storage(e: StorageEvent) {
      if (!e.key || e.key === 'quantlab-auth') reset()
    }
    window.addEventListener('pagehide', reset)
    window.addEventListener('storage', storage)
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => {
      seq.current++
      clearInterval(timer)
      window.removeEventListener('pagehide', reset)
      window.removeEventListener('storage', storage)
    }
  }, [])
  useEffect(() => {
    if (link) dialog.current?.showModal()
  }, [link])
  const latest = target?.latest
  const seconds = latest ? Math.max(0, Math.ceil((Date.parse(latest.next_issue_at) - now) / 1000)) : 0
  const pending = latest?.state === 'PENDING' && Date.parse(latest.expires_at) > now
  async function run(op: 'lookup' | 'issue' | 'revoke') {
    if (busy || !access) return
    if (op === 'revoke' && !confirm('确认撤销账号 ' + target?.target_id + ' 的这次重置链接？')) return
    const generation = ++seq.current
    const current = () => generation === seq.current && useTokenStore.getState().accessToken === access
    setBusy(true)
    say('')
    enter('')
    try {
      if (op === 'lookup') {
        setTarget(undefined)
        choose('')
        check(false)
        const result = await post<Target>(op, { email: email.trim() }, access)
        if (!current()) return
        if (result.found) setTarget(result)
        else say('未找到对应账号。')
      } else if (target && op === 'issue') {
        const result = await post<{ link: string; latest: RecordInfo }>(
          op,
          {
            email: email.trim(),
            target_id: target.target_id,
            proof: target.proof,
            proof_until: target.proof_until,
            previous_id: latest?.issue_id ?? null,
            verified: checked,
            method,
            reason: latest ? 'REISSUE' : 'FORGOT',
            admin_password: password,
          },
          access,
        )
        if (!current()) return
        const url = new URL(result.link)
        if (
          url.origin !== location.origin ||
          url.pathname !== '/reset-password' ||
          !/^#token=[A-Za-z0-9_-]{43}$/.test(url.hash) ||
          !result.latest
        )
          throw new Error()
        setTarget({ ...target, latest: result.latest, proof: '' })
        show(result.link)
      } else if (target && latest) {
        const res = await post<{ state: string }>(
          op,
          { target_id: target.target_id, issue_id: latest.issue_id },
          access,
        )
        if (!current()) return
        if (res.state !== 'REVOKED') throw new Error()
        setTarget({ ...target, latest: { ...latest, state: res.state } })
        say('链接已撤销。')
      }
    } catch (e) {
      if (!current()) return
      if (!(e instanceof ResetError && ['REAUTH_FAILED', 'RATE_LIMITED', 'INVALID_INPUT'].includes(e.reason)))
        clear()
      say(explain(e, op === 'lookup' ? '查询失败，请稍后重试。' : unknown))
    } finally {
      if (current()) setBusy(false)
    }
  }
  async function copy() {
    if (copying || !pending) return
    setCopying(true)
    const g = seq.current
    try {
      await navigator.clipboard.writeText(link)
      if (g === seq.current) {
        show('')
        say('已复制，请仅私发给已核验的本人。')
      }
    } catch {
      if (g === seq.current) say('复制失败，请检查剪贴板权限后重试。')
    } finally {
      setCopying(false)
    }
  }
  return (
    <section className="reset-box">
      <h1>密码重置</h1>
      <p>请使用完整注册邮箱定位用户。知道邮箱不能证明账号归属。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run('lookup')
        }}
      >
        <label>
          注册邮箱
          <input
            required
            type="email"
            maxLength={256}
            disabled={busy}
            autoComplete="off"
            value={email}
            onChange={(e) => {
              clear()
              setEmail(e.target.value)
            }}
          />
        </label>
        <button disabled={busy || !email.trim()}>查询账号</button>
      </form>
      {busy && <p role="status">处理中…</p>}
      {target && (
        <>
          <hr />
          <strong>
            账号 {target.target_id} · {target.username_hint} · {target.email_hint}
          </strong>
          {latest && (
            <p>
              最近链接 · {latest.state === 'PENDING' && !pending ? '已过期' : states[latest.state]} · 到期时间{' '}
              {new Date(latest.expires_at).toLocaleString()}
              {pending && (
                <button className="secondary" disabled={busy} onClick={() => run('revoke')}>
                  撤销链接
                </button>
              )}
            </p>
          )}
          {!target.eligible ? (
            <p>此账号不支持管理员重置。</p>
          ) : !target.proof || Date.parse(target.proof_until) <= now ? (
            <p>如需再次生成，请重新查询并核验本人身份。</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void run('issue')
              }}
            >
              <label>
                核验方式
                <select
                  required
                  value={method}
                  onChange={(e) => {
                    choose(e.target.value)
                    check(false)
                  }}
                >
                  <option value="">请选择可信渠道</option>
                  <option value="PRIOR_PRIVATE">此前核实过的私密渠道</option>
                  <option value="AUTHENTICATED_CONTACT">通过站内登录身份确认的渠道</option>
                </select>
              </label>
              <p>
                原因 · {latest ? '补发重置链接' : '用户忘记密码'}
                。不能仅凭新联系方式或截图核验。请勿索取用户密码或验证码。
              </p>
              <label>
                <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
                已核验申请人身份，确认通过原私密渠道交付{pending ? '并替换原链接' : ''}
              </label>
              <label>
                管理员当前密码
                <input
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => enter(e.target.value)}
                />
              </label>
              <button disabled={busy || !method || !password || !checked || seconds > 0}>
                {seconds > 0 ? seconds + ' 秒后可补发' : '生成重置链接'}
              </button>
            </form>
          )}
        </>
      )}
      {!link && message && <p role="status">{message}</p>}
      {link && (
        <dialog
          ref={dialog}
          onCancel={() => {
            show('')
            say('已关闭，未使用的链接仍可撤销。')
          }}
        >
          <h2>重置链接已生成</h2>
          <p>
            账号 {target?.target_id} · {target?.email_hint}
          </p>
          <p>持有链接即可改密，请仅私发本人。关闭后无法再次复制。</p>
          <p>到期时间 {new Date(latest!.expires_at).toLocaleString()}</p>
          {message && <p role="alert">{message}</p>}
          <button disabled={copying || !pending} onClick={copy}>
            {pending ? '复制链接' : '链接已过期'}
          </button>
          <button
            className="secondary"
            onClick={() => {
              show('')
              say('已关闭，未使用的链接仍可撤销。')
            }}
          >
            关闭
          </button>
        </dialog>
      )}
    </section>
  )
}
