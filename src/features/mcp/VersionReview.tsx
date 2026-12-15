import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Button, Card, Spin } from 'antd'
import { apiClient } from '@/api/client'
import { useTokenStore } from '@/store/auth'

type Snapshot = {
  version_ref?: string
  strategy_ref?: string
  formula_text: string
  version_no?: string
  id: number
  strategy_id: number
  can_view_formula: boolean
}

export default function VersionReview({version}:{version:string}) {
  const {id=''} = useParams()
  const user = useTokenStore(s=>s.userId)
  const query = useQuery({
    queryKey:['immutable-version',user,id,version],retry:false,gcTime:0,
    queryFn:async()=>{
      if(![id,version].every(s=>/^[1-9]\d*$/.test(s)))throw Error()
      const {data}=await apiClient.get<{version:Snapshot}>('/strategies/versions/'+version)
      const v=data.version
      const matches=(ref:string|undefined,n:number,want:string)=>ref ? ref===want : Number.isSafeInteger(n)&&String(n)===want
      if(!v.can_view_formula || !matches(v.version_ref,v.id,version) || !matches(v.strategy_ref,v.strategy_id,id))throw Error()
      return v
    }
  })
  if(query.isPending)return <Spin />
  if(query.isError)return <div role="alert">版本不可用或无权查看。<Button onClick={()=>query.refetch()}>重试</Button></div>
  return <Card title={'只读复核 · 版本 '+version}>
    <p>策略 {id} · 此页面保留本地编辑草稿。</p>
    <h3>选股条件</h3>
    <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{query.data.formula_text}</pre>
    <h3>完整版本记录</h3>
    <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(query.data,null,2)}</pre>
  </Card>
}
