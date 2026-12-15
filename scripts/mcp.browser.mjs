import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
test('login return, mobile scopes, keyboard approval and refusal',async t=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
 await server.listen()
 t.after(()=>server.close())
 const browser=await chromium.launch()
 t.after(()=>browser.close())
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:360,height:800}})
 p.setDefaultTimeout(8000)
 const decisions=[]
 await p.route('**/api/v1/**', async r=>{
 const req=r.request()
 let data={}
 if(req.url().includes('/mcp/consents/')){
 data={client_id:'example-client',account_hint:'***71',redirect_uri:'https://client.example/callback',scopes:['research:guide','backtest:run'],expires_at:new Date(Date.now()+600000).toISOString()}
 if(req.method()==='POST'){
 decisions.push(req.postDataJSON())
 data={redirect_uri:'https://client.example/callback?state=ok'}
 }
 }
 await r.fulfill({json:{code:0,data}})
 })
 await p.route('https://client.example/**',r=>r.fulfill({body:'done'}))
 await p.goto('/mcp/authorize/test')
 await p.waitForURL(/\/login\?next=/)
 assert.equal(new URL(p.url()).searchParams.get('next'),'/mcp/authorize/test')
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:71,isAuthenticated:true},version:0})))
 for(const approve of [true,false]){
 await p.goto('/mcp/authorize/test')
 await p.getByText('example-client').waitFor()
 assert.ok(await p.getByRole('checkbox',{name:'资料与校验'}).isChecked())
 const run=p.getByRole('checkbox',{name:'回测执行'})
 assert.ok(!await run.isChecked())
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 if(approve){await run.focus();await p.keyboard.press('Space');await p.getByRole('spinbutton',{name:'任务上限'}).fill('2')}
 const button=p.getByRole('button',{name:approve?'同意授权':'拒绝授权'})
 await button.focus();await p.keyboard.press('Enter')
 await p.waitForURL('https://client.example/**')
 assert.equal(decisions.at(-1).approve,approve)
 if(approve)assert.equal(decisions.at(-1).tasks,2)
 }
})
