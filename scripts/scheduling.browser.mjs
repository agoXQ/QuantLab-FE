import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
test('backtest detail',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 p.setDefaultTimeout(12000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 let job={id:21,version_id:15,strategy_id:8,status:'COMPLETED',formula_profile:'tdx_daily_v1'}
 let report={job_id:21,annual_return:.0682,cagr:.0584,win_rate:.4116,total_return:.3281,trade_count:6,sharpe_ratio:1,max_drawdown:0,volatility:0,equity_curve:[]}
 await p.route('**/api/v1/**',r=>r.fulfill({json:{code:0,data:{job,config:{},has_report:true,report,items:[]}}}))
 const open=async(label)=>{
 await p.goto('/backtests/21')
 await p.getByText(label,{exact:true}).first().waitFor()
 return p.locator('body').innerText()
 }
 Object.assign(job,{status:'QUEUED',scheduling:{queue_position:2,queued_ms:301000,delayed:true,stage:'QUEUED',stage_elapsed_ms:301000}})
 let text=await open('QUEUED')
 assert.match(text,/派发延迟.*排队第 2 位.*301 秒.*暂无估算/)
 Object.assign(job.scheduling,{queue_position:1,queued_ms:300000,delayed:false,estimated_finish_at:'2026-01-01T15:00:00Z'})
 text=await open('QUEUED')
 assert.match(text,/排队第 1 位.*300 秒.*预计完成/)
 assert.doesNotMatch(text,/派发延迟/)
 delete job.scheduling
 text=await open('QUEUED')
 assert.match(text,/暂无排队信息/)
})
