import { useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, Flex, InputNumber, Select, Spin } from 'antd'
import { useParams } from 'react-router-dom'
import { useTokenStore } from '@/store/auth'
import { decideConsent, getConsent, type Consent } from '@/api/mcp'

import { AccessPage } from './AccessPage'
import { scopes as permissions, date } from './accessLabels'

const info: Record<string,string> = {
  'research:guide':'查阅公式说明，检查公式能否编译',
  'strategy:read':'查看你的策略、公式和历史版本',
  'strategy:write':'申请保存私有策略，每次都需你确认',
  'backtest:read':'查看回测结果和获准访问的交易明细',
  'backtest:run':'提交回测任务，消耗任务额度',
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
        confirmation_version: approve && scopes.includes('strategy:write') ? 1 : 0,
        approve, scopes: approve ? scopes : [], minutes, tasks: approve && run ? tasks : 0,
      },request.redirect_uri)
      window.location.replace(destination)
    } catch {
      setError('无法确认操作结果。请核对账号授权记录，避免重复提交。')
    }
  }
  return <AccessPage compact title="连接外部客户端">
    <Card>
      {error ? <Alert type="error" showIcon title={error}/> : !request ? <Spin/> : <>
        <div className="qa-meta">
          <span>登录账号</span><strong>{request.account_hint}</strong>
          <span>客户端标识</span><code>{request.client_id}</code>
          <span>返回地址</span><code>{request.redirect_uri}</code>
        </div>
        <Alert type="warning" showIcon title="仅授权你信任的客户端"
          description="公式、策略和交易明细可能被发送给外部模型。撤销授权无法收回已发送的数据。"/>
        <fieldset>
          <legend>允许访问 <small>已选 {scopes.length} 项</small></legend>
          {request.scopes.filter(s => Object.hasOwn(permissions,s)).map(s =>
            <Checkbox key={s} checked={scopes.includes(s)} disabled={pending}
              onChange={e => setScopes(e.target.checked ? [...scopes,s] : scopes.filter(x => x!==s))}>
              <span className="qa-option"><strong>{permissions[s]}</strong><span>{info[s]}</span></span>
            </Checkbox>)}
        </fieldset>
        {scopes.includes('strategy:write') && <Alert type="info" showIcon title="请核对每一次保存"
          description="支持的客户端会在客户端对话框中展示改动，并代表你回传保存决定。请只授权你信任的客户端。不支持此功能时，请在 QuantLab 网页确认。"/>}
        <Flex wrap gap={16} className="qa-limits">
          <Flex align="center" gap={10}>授权时长
            <Select aria-label="授权时长" style={{width:116}} value={minutes} onChange={setMinutes}
              options={[{value:60,label:'1 小时'},{value:1440,label:'1 天'},{value:10080,label:'7 天'}]}/>
          </Flex>
          {run && <label>任务上限 <InputNumber aria-label="任务上限" min={1} max={2147483647}
            precision={0} value={tasks} onChange={n=>setTasks(n??0)}/> 次</label>}
        </Flex>
        <footer>
          <small>请求有效至 {date(request.expires_at)}</small>
          <Flex gap={10}>
            <Button disabled={pending} onClick={()=>submit(false)}>拒绝授权</Button>
            <Button type="primary" loading={pending} disabled={!scopes.length || (run && tasks<1)}
              onClick={()=>submit(true)}>同意授权</Button>
          </Flex>
        </footer>
      </>}
    </Card>
  </AccessPage>
}
