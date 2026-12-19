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
 report.cycle_metrics={cycle_win_rate:.393,sell_count:6,closed_cycles:3,mean_win:150,mean_loss:50,payoff_ratio:3,profit_factor:6}
 let body=await open('Profit Factor')
 for(const expected of ['41.16','39.30%','150.00','50.00','3.00','6.00','5.84%'])assert.ok(body.includes(expected),expected)
 report.cycle_metrics={sell_count:2,mean_win:150,closed_cycles:2,cycle_win_rate:1}
 body=await open('Profit Factor')
 assert.match(body,/不可用（缺少样本或有效分母）/)
 report.cycle_metrics={sell_count:0,closed_cycles:0}
 report.win_rate=0
 report.trade_count=0
 body=await open('Profit Factor')
 const card=await p.locator('.metric-card').filter({hasText:'成交价差胜率'}).innerText()
 assert.match(card,/无卖出成交/)
})
