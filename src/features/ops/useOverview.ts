import { useCallback, useEffect, useRef, useState } from 'react'
import { apiClient, ApiError } from '@/api/client'
import type { Props } from './api'

type Query = {
  window: string
  end?: string
  database?: string
  tableId?: string
  tableSort?: string
  tableOrder?: string
  slowSort?: string
  tablePage?: number
  slowPage?: number
}
type Snapshot<T> = { key: string; data?: T; error?: string }

// Each mounted overview owns one timer and one cancellable request.
// Keep the last success only while looking at the same interval.
export function useOverview<T>({
  deny,
  initial,
  home,
  database = false,
}: Props & { home: boolean; database?: boolean }) {
  const [body, set] = useState<Query>({
    window: initial.window ?? '15m',
    end: initial.end,
  })
  const [interval, change] = useState(30)
  const [result, publish] = useState<Snapshot<T>>()
  const control = useRef<{
    read: () => void
    period: (n: number) => void
  } | null>(null)
  const seconds = useRef(30)
  const key = JSON.stringify(body)
  useEffect(() => {
    let stopped = false,
      flight: AbortController | undefined,
      timer: number | undefined,
      due = 0,
      errors = 0
    let period = home || body.end ? 0 : seconds.current
    const active = () => !document.hidden && navigator.onLine
    function schedule() {
      window.clearTimeout(timer)
      if (stopped || flight || !period) return
      const delay = Math.min(300, period * 2 ** Math.min(errors, 6)) * 1000
      due = Date.now() + delay
      if (!active()) return
      timer = window.setTimeout(() => {
        if (active()) void read()
      }, delay)
    }
    async function read() {
      if (stopped || flight) return
      window.clearTimeout(timer)
      flight = new AbortController()
      try {
        const { data } = await apiClient.post<T>(
          database
            ? '/admin/observability/database'
            : '/admin/observability/dashboard',
          body,
          { signal: flight.signal, headers: { 'X-QuantLab-Control': '1' } },
        )
        if (!stopped) {
          errors = 0
          publish({ key, data })
        }
      } catch (e) {
        if (stopped) return
        if (
          e instanceof ApiError &&
          ([401, 403].includes(e.status) || e.reason === 'AUTH_UNAVAILABLE')
        ) {
          stopped = true
          publish(undefined)
          deny()
          return
        }
        errors++
        publish((prev) => ({
          key,
          data: prev?.key === key ? prev.data : undefined,
          error: '数据暂不可用',
        }))
      } finally {
        flight = undefined
        schedule()
      }
    }
    function visibility() {
      window.clearTimeout(timer)
      if (!period || !active() || flight || stopped) return
      if (Date.now() >= due) void read()
      else
        timer = window.setTimeout(() => {
          if (active()) void read()
        }, due - Date.now())
    }
    control.current = {
      read,
      period(n) {
        period = n
        schedule()
      },
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', visibility)
    window.addEventListener('offline', visibility)
    if (!period || active()) void read()
    return () => {
      stopped = true
      flight?.abort()
      control.current = null
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', visibility)
      window.removeEventListener('offline', visibility)
    }
  }, [body, deny, home, key, database])
  const setIntervalSeconds = useCallback((n: number) => {
    seconds.current = n
    change(n)
    control.current?.period(n)
  }, [])
  const refresh = () => control.current?.read()
  return {
    body,
    set,
    refresh,
    interval,
    setIntervalSeconds,
    data: result?.key === key ? result.data : undefined,
    error: result?.key === key ? result.error : undefined,
  }
}
