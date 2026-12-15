import { AccessPage } from './AccessPage'
import { date } from './accessLabels'
import { useEffect, useRef, useState } from 'react'
import { Button, Card, Flex, Spin, Tag } from 'antd'
import { Link, useParams } from 'react-router-dom'
import { useTokenStore } from '@/store/auth'
import { decideIntent, getIntent, type Intent } from '@/api/mcp'

type Preview = {
  draft: Record<string,unknown>
  target: {mode:string,source_strategy_id:string,source_version_id:string,expected_current_id:string}
  sources: Record<string,string>
  diff: {field:string,before:unknown,after:unknown}[]
}
const labels: Record<string,string> = {selection:'选股',ranking:'排序',buy:'买入',sell:'卖出',position:'仓位',rebalance:'调仓',risk:'风险'}
const fields:Record<string,string> = {title:'名称',formula_text:'选股条件',formula_profile:'公式环境',ranking_rule:'排序规则',buy_rule:'买入规则',sell_rule:'卖出规则',risk_rule:'风险规则',position_rule:'仓位规则',rebalance_rule:'调仓规则',trading_plan:'交易计划'}
const source: Record<string,string> = {user:'用户提供',default:'平台默认',disabled:'未启用',missing:'未指定'}
const rejected: Record<string,string> = {BASE_CHANGED:'版本已变化，请返回客户端重新预览。',EXPIRED:'确认已过期，请重新预览。',DECLINED:'已拒绝保存，草稿可在客户端继续修改。'}
const show = (value:unknown) => typeof value === 'string' ? value || '空' : JSON.stringify(value,null,2) ?? '空'

export default function Confirm() {
  const {id=''} = useParams()
  const user = useTokenStore(s=>s.userId)
  return <AccessPage title="确认私有策略保存">
    <Card>
      <Form key={id+'/'+user} id={id} />
    </Card>
  </AccessPage>
}

function Form({id}:{id:string}) {
  const [intent,setIntent] = useState<Intent>()
  const [preview,setPreview] = useState<Preview>()
  const [error,setError] = useState(false)
  const [busy,setBusy] = useState(false)
  const lock = useRef(false)
  const user = useTokenStore(s=>s.userId)
  useEffect(()=>{
    let active = true
    if(window.top!==window.self){setError(true);return}
    getIntent(id).then(data=>{
      if(!active)return
      if(data.state==='awaiting_confirmation'){
        const view:Preview=JSON.parse(data.preview_json)
        if(!view.draft || !view.target || !view.sources || !Array.isArray(view.diff))throw Error()
        setPreview(view)
      }
      setIntent(data)
    }).catch(()=>{if(active)setError(true)})
    return ()=>{active=false}
  },[id])
  async function decide(approve:boolean){
    if(!intent||lock.current)return
    lock.current=true
    setBusy(true)
    try {setIntent(await decideIntent(id,approve,intent.digest))}
    catch {setError(true)}
    finally {setBusy(false)}
  }
  const refresh = <Button onClick={()=>location.reload()}>重新查询</Button>
  if(error)return <div role="alert">暂时无法核对请求，请检查账号与授权。提交后请先查询结果。{refresh}</div>
  if(!intent)return <Spin />
  if(intent.state==='succeeded')return <Link to={'/strategies/'+intent.strategy_id+'/edit?version_id='+intent.version_id}>复核已保存版本 {intent.version_id}</Link>
  if(intent.state==='rejected')return <p role="status">{rejected[intent.reason] || '保存未通过，请重新预览。'}</p>
  if(intent.reason==='MANUAL_REVIEW')return <p role="status">需要人工核对，请保留原操作号并联系支持，勿重复保存。</p>
  if(intent.state!=='awaiting_confirmation')return <div role="status">已受理，等待版本回执。{refresh}</div>
  if(!preview)return <p>缺少预览，无法保存。</p>
  const t=preview.target
  return <>
    <Flex align="center" wrap gap={12}>
      <h2>{show(preview.draft.title)}</h2>
      <Tag color="green">仅本人可见</Tag>
    </Flex>
    <p className="qa-note">账号 {user} · 客户端 <code>{intent.client_id}</code></p>
    <div className="qa-impact">
      <strong>{t.mode==='append'?'追加版本并切换原策略的当前版本':t.mode==='copy'?'创建私有副本，保留原策略当前版本':'创建新的私有策略'}</strong>
      {t.mode!=='new'&&<div>来源策略 {t.source_strategy_id} · 来源版本 {t.source_version_id} · 预期当前版本 {t.expected_current_id}</div>}
    </div>
    <h3>七项规则来源</h3>
    <div className="qa-rules">{Object.entries(labels).map(([key,label])=>
      <div key={key}>{label}<small>{source[preview.sources[key]] ?? '未知'}</small></div>)}</div>
    <h3>变更明细 <small>{preview.diff.length} 项变更</small></h3>
    {!preview.diff.length&&<p>规则内容无变化</p>}
    {preview.diff.map(d=><section className="qa-diff" key={d.field}>
      <strong>{Object.hasOwn(fields,d.field) ? fields[d.field] : d.field}</strong>
      <div>
        <pre><span>原值</span> {show(d.before)}</pre>
        <pre><span>新值</span> {show(d.after)}</pre>
      </div>
    </section>)}
    <details><summary>完整草稿及摘要</summary><pre>{show(preview.draft)}</pre>{intent.digest}</details>
    <footer>
      <small>有效至 {date(intent.expires_at)}</small>
      <Flex gap={10}>
        <Button disabled={busy} onClick={()=>decide(false)}>拒绝保存</Button>
        <Button type="primary" disabled={busy} onClick={()=>decide(true)}>确认保存</Button>
      </Flex>
    </footer>
  </>
}
