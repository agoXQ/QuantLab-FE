import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Input, InputNumber, Modal, Tag } from 'antd'
import { apiClient } from '@/api/client'

type AccountQuota = {
  id: string
  hint: string
  limit: number
  used: number
  remaining: number
  source: 'custom' | 'expired' | 'default'
  version: string
}
type Action = 'reset' | 'pause' | 'set'
const route = '/mcp/quota-admin'
const headers = { 'X-QuantLab-Control':'1' }
const source = {custom:'单独配置', expired:'配置已过期', default:'默认额度'}

export function QuotaAdmin({user}:{user:number|null}) {
  const access = useQuery({
    queryKey:['quota-admin',user], enabled: !!user, retry:false, gcTime:0,
    queryFn:async () => (await apiClient.get<{enabled:boolean}>(route)).data.enabled
  })
  if (!access.data || access.isError) return null
  return <QuotaEditor />
}

function QuotaEditor() {
  const [email,setEmail] = useState('')
  const [quota,setQuota] = useState<AccountQuota>()
  const [limit,setLimit] = useState<number|null>(null)
  const [reason,setReason] = useState('')
  const [action,setAction] = useState<Action>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [success,setSuccess] = useState(false)
  const next = action==='reset' ? 20 : action==='pause' ? 0 : limit
  const valid = !!reason.trim() && !busy
  function clear() {
    setQuota(undefined)
    setReason('')
    setError('')
    setSuccess(false)
    setAction(undefined)
  }
  async function submit(write:boolean) {
    if (busy || (write && (!action || !quota || !valid || next==null))) return
    setBusy(true)
    const body = {email:email.trim().toLowerCase(), ...(write && {
      id:quota?.id,version:quota?.version,mode:action==='reset'?'reset':'set',
      limit:next,reason:reason.trim()
    })}
    if (!write) clear()
    try {
      const {data} = await apiClient.post<AccountQuota>(route+(write?'/update':'/lookup'),body,{headers})
      setQuota(data)
      setLimit(data.limit || 20)
      setReason('')
      setSuccess(write)
    } catch (err) {
      clear()
      setError((err instanceof Error ? err.message : '操作失败') + (write?'。请重新查询后核实额度。':''))
    } finally {
      setAction(undefined)
      setBusy(false)
    }
  }
  return <Card title="回测额度管理" extra={<Tag color="blue">管理员</Tag>}>
    <Flex vertical gap={14}>
      <Flex gap={8} wrap>
        <Input style={{flex:'1 1 180px'}} type="email" aria-label="注册邮箱" placeholder="输入完整注册邮箱"
          autoComplete="off" disabled={busy} value={email}
          onChange={e=>{clear();setEmail(e.target.value)}} onPressEnter={()=>email.trim() && submit(false)}/>
        <Button type="primary" disabled={!email.trim() || busy} onClick={()=>submit(false)}>查询账号</Button>
      </Flex>
      {error && <Alert type="error" showIcon message={error}/>}
      {success && <Alert type="success" showIcon message="额度已更新"/>}
      {quota && <>
        <Flex wrap gap={8} align="center">
          <strong style={{overflowWrap:'anywhere'}}>{quota.hint}</strong>
          <Tag>{source[quota.source]}</Tag>
        </Flex>
        <div>日上限 {quota.limit} 次 · 今日已占用 {quota.used} 次 · 剩余 {quota.remaining} 次</div>
        <div>上海时间零点更新。恢复默认仅将日上限改为 20 次，已用次数和在途任务保留。</div>
        <Flex wrap gap={10} align="center">
          <label>新日上限 <InputNumber aria-label="新日上限" min={1} max={2147483647} precision={0} disabled={busy} value={limit} onChange={setLimit}/> 次</label>
        </Flex>
        <Input aria-label="调整原因" maxLength={200} placeholder="填写调整原因，供审计使用" disabled={busy}
          value={reason} onChange={e=>{setReason(e.target.value);setSuccess(false)}}/>
        <Flex wrap gap={8}>
          <Button type="primary" disabled={!valid || !limit} onClick={()=>setAction('set')}>调整上限</Button>
          <Button disabled={!valid} onClick={()=>setAction('reset')}>恢复默认</Button>
          <Button danger disabled={!valid} onClick={()=>setAction('pause')}>暂停新增</Button>
        </Flex>
        <Modal title="确认回测额度变更" open={!!action} confirmLoading={busy} okText="确认调整" cancelText="取消"
          onCancel={()=>!busy && setAction(undefined)} onOk={()=>submit(true)}>
          <p style={{overflowWrap:'anywhere'}}>{email.trim()}</p>
          <p>日上限从 {quota.limit} 次改为 {next} 次。已占用 {quota.used} 次，调整后今日预计剩余 {Math.max(0,(next??0)-quota.used)} 次。</p>
          <p>原因：{reason}</p>
        </Modal>
      </>}
    </Flex>
  </Card>
}
