import { apiClient } from './client'

export interface Consent {
  client_id: string
  redirect_uri: string
  scopes: string[]
  expires_at: string
  account_hint: string
}
export interface Decision {
  confirmation_version: 0 | 1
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

export interface Grant {
  grant_id:string
  client_id:string
  scopes:string[]
  expires_at:string
  revoked:boolean
  task_limit:number
  last_used_at:string
}
export interface AuditEntry {
  request_id:string
  client_id:string
  action:string
  outcome:string
  occurred_at:string
  usage_delta:number
}
export const getGrants = async () => (await apiClient.get<{items:Grant[]}>('/mcp/grants')).data.items
export const revokeGrant = async (id:string) => apiClient.post('/mcp/grants/'+encodeURIComponent(id)+'/revoke', {},
  {headers:{'X-QuantLab-Control':'1'}})
export const getAudit = async (filter:string,cursor:string) => (await apiClient.get<{
  items:AuditEntry[],has_more:boolean,next_cursor:string
}>('/mcp/audit',{params:{filter,cursor}})).data

export interface Intent {
  client_id: string
  state: string
  digest: string
  expires_at: string
  preview_json: string
  reason: string
  strategy_id: string
  version_id: string
}
const intentPath = (id:string) => '/mcp/intents/' + encodeURIComponent(id)
export const getIntent = async (id:string) => (await apiClient.get<Intent>(intentPath(id))).data
export const decideIntent = async (id:string, approve:boolean, digest:string) =>
  (await apiClient.post<Intent>(intentPath(id)+'/decision',{approve,digest},
    {headers:{'X-QuantLab-Control':'1'}})).data
