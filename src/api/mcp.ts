import { apiClient } from './client'

export interface Consent {
  client_id: string
  redirect_uri: string
  scopes: string[]
  expires_at: string
  account_hint: string
}
export interface Decision {
  approve: boolean
  scopes: string[]
  minutes: number
  tasks: number
}

const path = (id: string) => '/mcp/consents/' + encodeURIComponent(id)
export async function getConsent(id: string) {
  return (await apiClient.get<Consent>(path(id))).data
}
export async function decideConsent(id: string, body: Decision, registered: string) {
  const result = await apiClient.post<{ redirect_uri: string }>(path(id) + '/decision', body,
    { headers: { 'X-QuantLab-Control': '1' } })
  const callback = new URL(result.data.redirect_uri)
  const target = new URL(registered)
  const loopback = target.protocol === 'http:' && ['127.0.0.1','[::1]'].includes(target.hostname)
  if ((!loopback && target.protocol !== 'https:') || callback.origin !== target.origin ||
      callback.pathname !== target.pathname || callback.username || callback.password || callback.hash) {
    throw new Error('授权返回地址无效')
  }
  return callback.href
}
