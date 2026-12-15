// Called from TestSaveRecovery with its isolated local Gateway.
import {createServer} from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const [gateway,path]=process.argv.slice(2)
const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
await server.listen()
const browser=await chromium.launch()
try {
 const p=await browser.newPage({baseURL:server.resolvedUrls.local[0]})
 p.setDefaultTimeout(10000)
 await p.addInitScript(()=>localStorage.setItem('quantlab-auth',JSON.stringify({state:{accessToken:'fixture',userId:725,isAuthenticated:true},version:0})))
 await p.route('**/api/v1/**',async route=>{
   const url=new URL(route.request().url())
   if(!/^\/api\/v1\/(mcp\/intents|strategies\/versions)\//.test(url.pathname))return route.fulfill({json:{code:0,data:{}}})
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
   await p.getByRole('button',{name:'确认保存'}).click()
   await p.getByText(/已受理/).waitFor()
 }else{
   await p.getByText(/CLOSE > 5/).first().waitFor()
 }
}finally{await browser.close();await server.close()}
