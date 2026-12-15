import { QuotaAdmin } from './QuotaAdmin'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Input, Modal, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { getAudit, getGrants, revokeGrant, type Grant } from '@/api/mcp'
import { useTokenStore } from '@/store/auth'

import { AccessPage } from './AccessPage'
import { clientLabel, date, scopes } from './accessLabels'

const actions: Record<string,string> = {
  capabilities:'查看可用功能', research_guide:'查阅研究指南', formula_functions:'查询公式函数', formula_check:'校验公式',
  strategy_list:'查看策略列表', strategy_get:'查看策略', strategy_preview:'预览策略', strategy_save:'保存策略',
  backtest_preview:'回测预检', backtest_run:'提交回测', backtest_cancel:'取消回测', backtest_list:'查看回测列表',
  backtest_report:'查看回测报告', backtest_status:'查询回测状态', backtest_details:'查看回测明细',
  backtest_compare:'比较回测结果', operation_get:'查询操作结果',
  'grant.create':'授权客户端', 'grant.revoke':'撤销授权',
}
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

  return <AccessPage title="MCP 客户端" links={<>
    <Link to="/settings">返回设置</Link>
    <Link to="/mcp">接入指南与 Skills 下载</Link>
  </>}>
    <Flex vertical gap={20}>
      <QuotaAdmin user={user}/>
      <Card title="客户端授权" loading={grants.isLoading}>
        {grants.isError ? <Button onClick={()=>grants.refetch()}>重新加载</Button> :
          !grants.data?.length ? <span>还没有授权记录</span> :
          grants.data.map(g=><section key={g.grant_id} className="qa-client">
            <Flex justify="space-between" wrap gap={8} align="center">
              <strong>{clientLabel(g.client_id)}</strong>
              {g.revoked ? <Tag>已撤销</Tag> : Date.parse(g.expires_at)<=Date.now() ? <Tag>已过期</Tag> :
                <Button danger aria-label={'撤销 '+g.client_id} onClick={()=>{revoke.reset();setTarget(g)}}>撤销授权</Button>}
            </Flex>
            <Flex wrap gap={6} className="qa-tags">
              {g.scopes.map(s=><Tag key={s}>{Object.hasOwn(scopes,s) ? scopes[s] : s}</Tag>)}
            </Flex>
            <div className="qa-stats">
              <div><small>客户端最近访问</small>{g.last_used_at ? date(g.last_used_at) : '暂无记录'}</div>
              <div><small>授权到期</small>{date(g.expires_at)}</div>
              <div><small>回测任务上限</small>{g.scopes.includes('backtest:run') ? g.task_limit+' 次' : '未授权'}</div>
            </div>
            <details><summary>查看授权标识</summary>客户端标识 <code>{g.client_id}</code><br/>授权编号 <code>{g.grant_id}</code></details>
          </section>)}
      </Card>
      <Card title="调用记录">
        <Input.Search aria-label="搜索调用记录" placeholder="操作号、请求号或工具名" allowClear enterButton="查询"
          onSearch={s=>{setFilter(s.trim());setPages([''])}}/>
        <p className="qa-note">按时间倒序展示。提交回测成功表示任务已创建，完成状态请查看回测报告。</p>
        {audit.isError ? <Button onClick={()=>audit.refetch()}>重试查询</Button> :
          audit.isLoading ? '正在加载…' : !audit.data?.items.length ? '没有匹配的记录' :
            audit.data.items.map(r=><section key={r.request_id} className="qa-event">
              <div className="qa-event-head">
                <strong>{Object.hasOwn(actions,r.action) ? actions[r.action] : r.action}</strong>
                <Tag color={['charged','succeeded','ok'].includes(r.outcome)?'green':
                  ['failed','rejected','invalid_request','RATE_LIMITED'].includes(r.outcome)?'red':'blue'}>
                  {Object.hasOwn(stateLabel,r.outcome) ? stateLabel[r.outcome] : r.outcome}
                </Tag>
                {!!r.usage_delta && <span className="qa-charge">消耗 {r.usage_delta} 次额度</span>}
              </div>
              <div className="qa-note">{date(r.occurred_at)} · {clientLabel(r.client_id)}</div>
              <details><summary>技术详情</summary>工具 <code>{r.action}</code><br/>
                客户端标识 <code>{r.client_id}</code><br/>请求号 <code>{r.request_id}</code>
              </details>
            </section>)}
        <footer>
          <small>第 {pages.length} 页</small>
          <Flex gap={8}>
            <Button disabled={pages.length===1} onClick={()=>setPages(pages.slice(0,-1))}>上一页</Button>
            <Button disabled={!audit.data?.has_more} onClick={()=>setPages([...pages,audit.data!.next_cursor])}>下一页</Button>
          </Flex>
        </footer>
      </Card>
    </Flex>
    <Modal open={!!target} title="撤销授权" okText="确认撤销" cancelText="取消" confirmLoading={revoke.isPending}
      onOk={()=>target&&revoke.mutate(target.grant_id)} onCancel={()=>setTarget(undefined)}>
      <p style={{overflowWrap:'anywhere'}}>客户端标识 {target?.client_id}<br/>授权编号 {target?.grant_id}</p>
      <p>已提交的回测仍归你的账号所有，可在网站查看。已返回给客户端的数据不会被收回。</p>
      {revoke.isError&&<Alert type="error" message="撤销未确认，请刷新记录后重试"/>}
    </Modal>
  </AccessPage>
}
