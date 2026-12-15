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
   if(!/^\/api\/v1\/(mcp\/intents|strategies\/versions|backtests)\//.test(url.pathname))return route.fulfill({json:{code:0,data:{}}})
   const req=route.request()
   const response=await p.request.fetch(gateway+url.pathname,{
     method:req.method(),data:req.postData()??undefined,
     headers:{...req.headers(),origin:'https://ql.example'}
   })
   if(!response.ok())console.error(req.method(),response.status())
   await route.fulfill({response})
 })
 await p.goto(path)
 if(path.startsWith('/mcp/confirm/')){
   if(process.argv[4]) await p.getByText('新值 '+process.argv[4],{exact:false}).first().waitFor()
   await p.getByRole('button',{name:'确认保存'}).click()
   await p.getByText(/已受理/).waitFor()
 }else if(path.startsWith('/backtests/')){
   await p.getByText(/已计入.*任务额度/).first().waitFor()
   if(process.argv[4]==='report'){
     await p.getByText('年化收益',{exact:true}).first().waitFor()
     await p.getByText('最大回撤',{exact:true}).first().waitFor()
     await p.getByText(/交易记录/).first().waitFor()
   }else await p.getByText('CANCELLED',{exact:true}).first().waitFor()
 }else{
   await p.getByText(/CLOSE > 5/).first().waitFor()
 }
}finally{await browser.close();await server.close()}
