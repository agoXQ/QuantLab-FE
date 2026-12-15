import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Flex, Progress, Skeleton, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { apiClient } from '@/api/client'
import { useTokenStore } from '@/store/auth'

type DailyQuota = {
  limit: number
  used: number
  remaining: number
  source: 'default' | 'custom' | 'expired'
}

async function loadQuota() {
  const {data} = await apiClient.get<DailyQuota>('/mcp/quota')
  if (![data?.limit,data?.used,data?.remaining].every(n=>Number.isSafeInteger(n) && n>=0)
      || !['default','custom','expired'].includes(data.source)) throw new Error('额度数据不可用')
  return data
}

export default function DailyQuotaCard() {
  const user = useTokenStore(s=>s.userId)
  const {data:q, isPending, isFetching, isError, refetch} = useQuery({
    queryKey:['mcp-daily-quota',user], queryFn:loadQuota, enabled:!!user,
    retry:false, gcTime:0, refetchInterval:30000, refetchOnWindowFocus:'always'
  })
  const low = q && q.limit>0 && q.remaining/q.limit<0.2
  const warning = !q ? '' : q.source==='expired' ? '单独配置已过期，暂时无法提交新回测。'
    : !q.limit ? '当前账号已暂停新增 MCP 回测。'
    : !q.remaining ? '今日额度已用尽，明天 00:00（北京时间）恢复。'
    : low ? '剩余额度不足 20%，请合理安排回测。' : ''
  return <section aria-label="今日 MCP 回测额度">
    <Card title="今日 MCP 回测额度" extra={<Button type="text" aria-label="刷新额度" loading={isFetching}
      icon={<ReloadOutlined/>} onClick={()=>refetch()}/>}>
      {isPending ? <Skeleton active paragraph={{rows:1}}/> : isError || !q ?
        <Alert type="error" showIcon message="额度暂不可用，请刷新重试"/> :
        <Flex vertical gap={10}>
          <div className="mcp-meter">
            {([['今日上限',q.limit],['已使用',q.used],['剩余',q.remaining]] as const).map(([label,n])=>
              <div key={label}><Typography.Text type="secondary">{label}</Typography.Text>
                <div><strong>{n}</strong> 次</div></div>)}
          </div>
          <Progress percent={q.limit ? Math.min(100,100*q.used/q.limit) : 0} showInfo={false}
            strokeColor={low?'#e99a44':'#38ba91'} aria-label="今日已用比例"/>
          {warning && <Alert type="warning" showIcon message={warning}/>}
          <Typography.Text type="secondary">北京时间每天 00:00 重置。已使用含在途预留，所有客户端共享，网站回测单独计算。</Typography.Text>
        </Flex>}
    </Card>
  </section>
}
