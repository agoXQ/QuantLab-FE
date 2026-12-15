import { useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, Flex, InputNumber, Select, Spin, Typography } from 'antd'
import { useParams } from 'react-router-dom'
import { useTokenStore } from '@/store/auth'
import { decideConsent, getConsent, type Consent } from '@/api/mcp'

const permissions: Record<string, string> = {
  'research:guide': '资料与校验',
  'strategy:read': '策略读取',
  'strategy:write': '策略写入',
  'backtest:read': '回测读取',
  'backtest:run': '回测执行',
}

export default function Authorize() {
  const { id = '' } = useParams()
  const user = useTokenStore(s => s.userId)
  return <ConsentForm key={id + '/' + user} id={id} />
}

function ConsentForm({ id }: { id: string }) {
  const [request,setRequest] = useState<Consent>()
  const [scopes,setScopes] = useState<string[]>([])
  const [minutes,setMinutes] = useState(60)
  const [tasks,setTasks] = useState(1)
  const [pending,setPending] = useState(false)
  const [error,setError] = useState('')
  const run = scopes.includes('backtest:run')
  useEffect(() => {
    let active = true
    if (window.top !== window.self) {
      setError('请在独立浏览器窗口打开授权链接。')
      return
    }
    getConsent(id).then(data => {
      if (!active) return
      setRequest(data)
      setScopes(data.scopes.filter(s => s === 'research:guide'))
    }).catch(() => {
      if (active) setError('无法读取请求。请核对登录账号，或回到客户端重新连接。')
    })
    return () => { active = false }
  },[id])

  async function submit(approve: boolean) {
    if (!request || pending) return
    setPending(true)
    try {
      const destination = await decideConsent(id, {
        approve, scopes: approve ? scopes : [], minutes, tasks: approve && run ? tasks : 0,
      },request.redirect_uri)
      window.location.replace(destination)
    } catch {
      setError('无法确认操作结果。请核对账号授权记录，避免重复提交。')
    }
  }
  return (
    <main style={{maxWidth:540,margin:'5vh auto',padding:12,overflowWrap:'anywhere'}}>
      <Card>
        <Flex vertical gap={16}>
          <Typography.Text type="secondary">QuantLab · MCP</Typography.Text>
          <Typography.Title level={2} style={{margin:0}}>连接外部客户端</Typography.Title>
          {error ? <Alert type="error" showIcon message={error}/> : !request ? <Spin/> : <>
            <div>登录账号 {request.account_hint} · 客户端标识
              <div><strong>{request.client_id}</strong></div>
              <Typography.Text type="secondary">完成后返回 {request.redirect_uri}</Typography.Text>
            </div>
            <Alert type="warning" showIcon message="仅授权你信任的客户端"
              description="客户端可能将公式、策略和交易明细发送给外部模型。撤销授权无法收回已发送的数据。"/>
            <fieldset style={{border:0,margin:0,padding:0}}>
              <legend>允许访问</legend>
              <Flex vertical gap={10}>
                {request.scopes.filter(s => Object.hasOwn(permissions,s)).map(s =>
                  <Checkbox key={s} checked={scopes.includes(s)} disabled={pending}
                    onChange={e => setScopes(e.target.checked ? [...scopes,s] : scopes.filter(x => x!==s))}>
                    {permissions[s]}
                  </Checkbox>)}
              </Flex>
            </fieldset>
            {scopes.includes('strategy:write') && <small>每次保存仍须在 QuantLab 单独确认。</small>}
            {run && <label>任务上限 <InputNumber aria-label="任务上限" min={1} max={2147483647}
              precision={0} value={tasks} onChange={n=>setTasks(n??0)}/> 次</label>}
            <Flex align="center" gap={12}>授权时长
              <Select aria-label="授权时长" style={{width:130}} value={minutes} onChange={setMinutes}
                options={[{value:60,label:'1 小时'},{value:1440,label:'1 天'},{value:10080,label:'7 天'}]}/>
            </Flex>
            <small>本次请求有效至 {new Date(request.expires_at).toLocaleString()}</small>
            <Flex gap={12} wrap>
              <Button disabled={pending} onClick={()=>submit(false)}>拒绝授权</Button>
              <Button type="primary" loading={pending} disabled={!scopes.length || (run && tasks<1)}
                onClick={()=>submit(true)}>同意授权</Button>
            </Flex>
          </>}
        </Flex>
      </Card>
    </main>
  )
}
