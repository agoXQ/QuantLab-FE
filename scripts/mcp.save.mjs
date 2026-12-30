// Browser checks use only the local Gateway and a synthetic session.
import {createServer} from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const [gateway,path]=process.argv.slice(2)
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
await server.listen()
const browser=await chromium.launch()
try {
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 p.setDefaultTimeout(10000)
 await p.addInitScript(owner=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:owner,isAuthenticated:true},version:0})), Number(process.argv[5] || (path.startsWith('/backtests/')?913:725)))
 await p.route('**/api/v1/**',async route=>{
   const url=new URL(route.request().url())
   if (url.pathname.startsWith('/api/v1/users/')) return route.fulfill({json:{code:0,data:{user:{id:Number(url.pathname.split('/').pop()),username:'Fixture',status:1}}}})
   if(!/^\/api\/v1\/(mcp\/(intents|consents|grants|audit)(\/|$)|strategies\/versions\/|backtests(\/|$))/.test(url.pathname))return route.fulfill({json:{code:0,data:{}}})
   const req=route.request()
   const response=await p.request.fetch(gateway+url.pathname+url.search,{
     method:req.method(),data:req.postData()??undefined,
     headers:{...req.headers(),origin:'https://ql.example'}
   })
   if(!response.ok())console.error(req.method(),response.status())
   await route.fulfill({response})
 })
 await p.goto(path)
 if(path.startsWith('/mcp/authorize/')){
   const approve=process.argv[4]==='approve'
   await p.getByText(process.argv[6],{exact:true}).waitFor()
   if(approve){
     for(const name of ['策略读取','策略写入','回测读取','回测执行']){
       await p.getByRole('checkbox',{name}).check()
     }
     await p.getByRole('spinbutton',{name:'任务上限'}).fill(process.argv[7])
   }
   await p.getByRole('button',{name:approve?'同意授权':'拒绝授权'}).click()
   await p.getByText('Local callback received',{exact:true}).waitFor()
 }else if(path==='/settings/mcp' && process.argv[4]==='audit'){
   const op=process.argv[6]
   const input=p.getByPlaceholder('操作号、请求号或工具名')
   await input.fill(op)
   const query=p.waitForResponse(r=>new URL(r.url()).searchParams.get('filter')===op && r.ok())
   await input.press('Enter')
   await query
   await p.getByText('已扣额',{exact:true}).waitFor()
   await p.getByText('操作成功',{exact:true}).waitFor()
   await p.getByText(/消耗 1 次额度$/).waitFor()
 }else if(path==='/settings/mcp'){
   await p.getByRole('button',{name:'撤销 '+process.argv[6]}).click()
   await p.getByRole('button',{name:'确认撤销'}).click()
   await p.getByText('已撤销',{exact:true}).waitFor()
 }else if(path.startsWith('/mcp/confirm/')){
   if(process.argv[4]) await p.getByText('新值 '+process.argv[4],{exact:false}).first().waitFor()
   await p.getByRole('button',{name:'确认保存'}).click()
   await p.getByText(/已受理/).waitFor()
 }else if(path.startsWith('/backtests/')){
   await p.getByText('已使用 1 次回测额度',{exact:true}).waitFor()
   if(process.argv[4]==='report'){
     await p.getByText('线性年化收益率',{exact:true}).first().waitFor()
     await p.getByText('最大回撤',{exact:true}).first().waitFor()
     await p.getByText(/交易记录/).first().waitFor()
   }else await p.getByText('CANCELLED',{exact:true}).first().waitFor()
 }else{
   await p.getByText(/CLOSE > 5/).first().waitFor()
 }
}finally{await browser.close();await server.close()}
