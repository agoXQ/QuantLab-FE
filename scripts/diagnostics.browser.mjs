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
 let reads=0
 p.on('request',r=>{if(r.url().includes('/21/report'))reads++})
 Object.assign(job,{mcp_charged:true,quota_status:"pending",status:'RUNNING',stage:'POST_RUN_VERIFICATION',stage_elapsed_ms:3500,progress:.999})
 let text=await open('RUNNING')
 assert.doesNotMatch(text,/100%/)
 assert.equal(reads,0);assert.match(text,/待核对/)
 assert.match(text,/执行后校验.*3 秒/)
 Object.assign(job,{status:'FAILED',quota_status:'refunded',error_code:'INPUT_SNAPSHOT_CHANGED',stage:'PRE_RUN_VERIFICATION',requires_new_preview:true,retryable:false,error_message:'secret_token',diagnostic_id:'d1',differences:[{field:'market_block',start:'2024-04-01',end:'2024-04-12',count:2}]})
 text=await open('回测失败')
 assert.match(text,/执行前校验.*行情块.*2024-04-12.*2 项.*诊断号 d1/)
 assert.match(text,/已返还/);assert.doesNotMatch(text,/secret_token|重试任务/)
 assert.equal(await p.getByRole('link',{name:'重新预检'}).getAttribute('href'),'/strategies/8/backtest?version_id=15')
 Object.assign(job,{status:'COMPLETED',progress:1})
 await open('净值曲线')
 assert.ok(reads>0)
})
