import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Input, Modal, Tag, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { getAudit, getGrants, revokeGrant, type Grant } from '@/api/mcp'
import { useTokenStore } from '@/store/auth'

const date = (iso:string) => new Date(iso).toLocaleString()
const stateLabel: Record<string,string> = { ok:'成功', accepted:'已受理', awaiting_confirmation:'待确认', dispatching:'派发中', reconciling:'对账中', succeeded:'操作成功', charged:'已扣额', rejected:'已拒绝', pending:'处理中', failed:'失败', invalid_request:'请求无效', RATE_LIMITED:'已限流' }

export default function Settings() {
  const user = useTokenStore(s=>s.userId)
  return <Account key={user} user={user}/>
}

function Account({user}:{user:number|null}) {
  const [target,setTarget] = useState<Grant>()
  const [filter,setFilter] = useState('')
  const [pages,setPages] = useState([''])
  const grants = useQuery({queryKey:['mcp-grants',user],queryFn:getGrants,retry:false,gcTime:0})
  const audit = useQuery({queryKey:['mcp-audit',user,filter,pages.at(-1)],
    queryFn:()=>getAudit(filter,pages.at(-1)??''),retry:false,gcTime:0})
  const revoke = useMutation({
    mutationFn:revokeGrant,
    onSuccess:async ()=>{
      setTarget(undefined)
      setPages([''])
      await Promise.all([grants.refetch(),audit.refetch()])
    }
  })

  return <main style={{maxWidth:820,margin:'auto',padding:'24px 12px',overflowWrap:'anywhere'}}>
    <Flex vertical gap={16}>
      <Link to="/settings">返回设置</Link>
      <Typography.Title level={2} style={{margin:0}}>MCP 客户端</Typography.Title>
      <Link to="/mcp">接入指南与 Skills 下载</Link>
      <Typography.Text type="secondary">查看授权范围与调用记录。撤销后，客户端将无法继续使用这份授权。</Typography.Text>
      <Card title="客户端授权" loading={grants.isLoading}>
        {grants.isError ? <Button onClick={()=>grants.refetch()}>重新加载</Button> :
        <Flex gap={12} vertical>
          {!grants.data?.length && <span>还没有授权记录</span>}
          {grants.data?.map(g=><section key={g.grant_id} style={{borderBottom:'1px solid #8883',paddingBottom:12}}>
            <Flex justify="space-between" wrap gap={8} align="center">
              <strong>{g.client_id}</strong>
              {g.revoked ? <Tag>已撤销</Tag> : Date.parse(g.expires_at)<=Date.now() ? <Tag>已过期</Tag> :
                <Button danger aria-label={'撤销 '+g.client_id} onClick={()=>{revoke.reset();setTarget(g)}}>撤销授权</Button>}
            </Flex>
            <p>{g.scopes.map(s=><Tag key={s}>{s}</Tag>)}</p>
            <div><small>客户端最近访问 {g.last_used_at ? date(g.last_used_at) : "暂无记录"}</small></div>
            <small>到期时间 {date(g.expires_at)} · 授权上限 {g.task_limit} 次</small>
          </section>)}
        </Flex>}
      </Card>
      <Card title="调用记录">
        <Flex vertical gap={12}>
          <Input.Search placeholder="操作号、请求号或工具名" allowClear onSearch={s=>{setFilter(s.trim());setPages([''])}}/>
          {audit.isError ? <Button onClick={()=>audit.refetch()}>重试查询</Button> :
            audit.isLoading ? '正在加载…' : !audit.data?.items.length ? '没有匹配的记录' :
              audit.data.items.map(r=><section key={r.request_id}>
                <Flex wrap gap={8}><strong>{r.action}</strong><Tag>{stateLabel[r.outcome]??r.outcome}</Tag></Flex>
                <div>{date(r.occurred_at)} · {r.client_id} · 额度变化 {r.usage_delta}</div>
                <small>请求号 {r.request_id}</small>
              </section>)}
          <Flex gap={8}>
            <Button disabled={pages.length===1} onClick={()=>setPages(pages.slice(0,-1))}>上一页</Button>
            <Button disabled={!audit.data?.has_more} onClick={()=>setPages([...pages,audit.data!.next_cursor])}>下一页</Button>
          </Flex>
        </Flex>
      </Card>
    </Flex>
    <Modal open={!!target} title="撤销授权" okText="确认撤销" cancelText="取消" confirmLoading={revoke.isPending}
      onOk={()=>target&&revoke.mutate(target.grant_id)} onCancel={()=>setTarget(undefined)}>
      <p style={{overflowWrap:'anywhere'}}>{target?.client_id}</p>
      <p>已提交的回测仍归你的账号所有，可在网站查看。已返回给客户端的数据不会被收回。</p>
      {revoke.isError&&<Alert type="error" message="撤销未确认，请刷新记录后重试"/>}
    </Modal>
  </main>
}
