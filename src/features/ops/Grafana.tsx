import { useEffect, useRef, useState } from 'react'
import { Button, Alert, Space } from 'antd'
import { apiClient } from '@/api/client'

const origin = 'https://grafana.' + location.host
export default function Grafana({ standalone }: { standalone: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [attempt, retry] = useState(0)
  const [failure, setFailure] = useState(false)
  const [blocked, setBlocked] = useState(false)
  useEffect(() => {
    // The global no-referrer policy serializes Origin as null for form POST.
    // Send only the origin during this cross-origin handoff.
    const policy = document.querySelector<HTMLMetaElement>(
      'meta[name="referrer"]',
    )
    const previous = policy?.content
    if (policy) policy.content = 'strict-origin'
    const controller = new AbortController()
    const { signal } = controller
    const fail = () => {
      if (!signal.aborted) setFailure(true)
    }
    const message = (event: MessageEvent) => {
      if (
        event.origin === origin &&
        event.source === frame.current?.contentWindow &&
        event.data === 'grafana-denied'
      )
        fail()
    }
    window.addEventListener('message', message)
    const start = setTimeout(async () => {
      try {
        const { data } = await apiClient.post<{ ticket: string }>(
          '/admin/grafana/tickets',
          { mode: standalone ? 'window' : 'embed' },
          { signal, headers: { 'X-QuantLab-Control': '1' } },
        )
        if (signal.aborted) return
        if (!/^[A-Za-z0-9_-]{43}$/.test(data.ticket)) return fail()
        const form = document.createElement('form')
        form.method = 'post'
        form.action = origin + '/_ql/exchange'
        form.target = standalone ? '_self' : 'ql-grafana-' + attempt
        const input = document.createElement('input')
        input.name = 'ticket'
        input.type = 'hidden'
        input.value = data.ticket
        form.append(input)
        document.body.append(form)
        form.submit()
        form.remove()
      } catch {
        fail()
      }
    }, 0)
    return () => {
      if (policy && previous) policy.content = previous
      clearTimeout(start)
      controller.abort()
      window.removeEventListener('message', message)
    }
  }, [standalone, attempt])
  function open() {
    const child = window.open('/admin/grafana/open', '_blank')
    if (child) child.opener = null
    setBlocked(!child)
  }
  return (
    <>
      <Space wrap>
        <h2>Grafana</h2>
        {!standalone && <Button onClick={open}>新窗口打开</Button>}
        <Button
          onClick={() => {
            setFailure(false)
            retry((n) => n + 1)
          }}
        >
          重新打开
        </Button>
      </Space>
      <p>
        此处可查询原始日志，不受站内二次脱敏和 24
        小时限制。自定义看板由组织成员共享，修改预置看板请先另存为副本。
      </p>
      {blocked && (
        <Alert type="warning" message="浏览器已拦截弹窗，请允许打开新窗口。" />
      )}
      {failure ? (
        <Alert
          type="error"
          message="Grafana 暂不可用或会话已失效，请重新打开。"
        />
      ) : (
        !standalone && (
          <iframe
            key={attempt}
            ref={frame}
            title="Grafana"
            name={'ql-grafana-' + attempt}
            referrerPolicy="strict-origin"
            style={{ border: 0, width: '100%', height: '76vh' }}
            onLoad={() => {
              const current = frame.current
              if (!current) return
              try {
                if (current.contentWindow?.location.href === 'about:blank')
                  return
              } catch {
                /* independent origin */
              }
              fetch(origin + '/_ql/status', {
                credentials: 'include',
                cache: 'no-store',
                signal: AbortSignal.timeout(8000),
              })
                .then((r) => {
                  if (!r.ok) throw Error()
                })
                .catch(() => {
                  if (current === frame.current) setFailure(true)
                })
            }}
          />
        )
      )}
    </>
  )
}
