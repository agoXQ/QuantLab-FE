import { useQuery } from '@tanstack/react-query'
import { apiClient, ApiError } from '@/api/client'
import { useTokenStore } from '@/store/auth'
import { useEffect, useState } from 'react'
const base = '/admin/observability'
export function useOpsAccess(native = false, allowed = true) {
  const id = useTokenStore((s) => s.userId)
  return useQuery({
    queryKey: ['ops-access', id, native],
    enabled: !!id && allowed,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
    queryFn: async ({ signal }) =>
      (
        await apiClient.get<{ enabled: boolean }>(
          (native ? '/admin/grafana' : base) + '/access',
          { signal },
        )
      ).data.enabled === true,
  })
}
export type Range = {
  window?: string
  start?: string
  end?: string
  kind?: string
  unit?: string
  status?: string
}
export type Props = { deny: () => void; initial: Range }
export const windows = { '15m': '15 分钟', '1h': '1 小时', '24h': '24 小时' }
export function clock(date?: string) {
  return date
    ? new Date(date).toLocaleTimeString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
      })
    : '—'
}
export function useRead<T>(path: string, body: object, deny: () => void) {
  const [result, set] = useState<{ body: object; data?: T; error?: string }>()
  useEffect(() => {
    const c = new AbortController()
    apiClient
      .post<T>(base + path, body, {
        headers: { 'X-QuantLab-Control': '1' },
        signal: c.signal,
      })
      .then(({ data }) => {
        if (!c.signal.aborted) set({ body, data })
      })
      .catch((e: unknown) => {
        if (c.signal.aborted) return
        if (
          e instanceof ApiError &&
          ([401, 403].includes(e.status) || e.reason === 'AUTH_UNAVAILABLE')
        ) {
          deny()
          return
        }
        set({
          body,
          error:
            e instanceof ApiError && e.status === 410
              ? '分页已过期，请重新搜索'
              : e instanceof ApiError && e.status === 400
                ? '请检查时间和筛选条件'
                : e instanceof ApiError && e.status === 429
                  ? '查询频繁，请稍后重试'
                  : '数据暂不可用',
        })
      })
    return () => c.abort()
  }, [body, path, deny])
  return result?.body === body ? result : { data: undefined, error: undefined }
}
