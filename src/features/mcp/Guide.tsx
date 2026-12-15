import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import './guide.css'

const labels: Record<string,string> = {
  all:'整包', 'quantlab-formula-generation':'公式生成', 'quantlab-formula-optimization':'公式优化',
  'quantlab-strategy-generation':'策略生成', 'quantlab-strategy-optimization':'单候选策略优化',
  'quantlab-backtest-analysis':'回测分析',
}
type Package = {name:string;file:string;sha256:string;tools:Record<string,string[]>}
type Manifest = {version:string;packages:Package[];changes:string;contract:string;profile:string;tested_clients:string[]}
const showDownloads = import.meta.env.VITE_SKILLS_RELEASE !== 'false'
const versionPattern = /^\d+\.\d+\.\d+(-rc\.\d+)?$/

async function read(path:string) {
  const response = await fetch('/skills/'+path,{credentials:'omit',cache:'no-cache'})
  if (!response.ok) throw new Error('清单不可用')
  return response.json()
}

async function releases() {
  const data:{versions:string[];current:string} = await read('releases.json')
  if (!Array.isArray(data.versions) || !data.versions.includes(data.current) ||
      !data.versions.every(v=>typeof v==='string' && versionPattern.test(v))) throw new Error('版本错误')
  return data
}

async function manifest(version:string) {
  const m:Manifest = await read(version+'/manifest.json')
  if (m.version!==version || !Array.isArray(m.packages) || m.packages.length!==6 ||
      new Set(m.packages.map(p=>p.name)).size!==6 || !m.packages.every(p=>
        Object.hasOwn(labels,p.name) && p.file===(p.name==='all'?'quantlab-skills':p.name)+'.zip' &&
        /^[a-f0-9]{64}$/.test(p.sha256) && p.tools && Object.values(p.tools).every(scopes=>Array.isArray(scopes) && scopes.every(s=>typeof s==='string'))) ||
      !Array.isArray(m.tested_clients) || ![m.changes,m.contract,m.profile,...m.tested_clients].every(x=>typeof x==='string'))
    throw new Error('清单错误')
  return m
}

function Downloads() {
  const [selected,setSelected]=useState('')
  const index=useQuery({queryKey:['skill-releases'],queryFn:releases,retry:false})
  const version=index.data?.versions.includes(selected)?selected:index.data?.current??''
  const result=useQuery({queryKey:['skill-manifest',version],queryFn:()=>manifest(version),enabled:!!version,retry:false})
  const folder='/skills/'+version+'/'
  const data=result.data
  return <section id="downloads">
    <h2>下载 Skills</h2>
    {index.data && <label>发行版本 <select value={version} onChange={e=>setSelected(e.target.value)}>
      {index.data.versions.map(v=><option key={v} value={v}>{v}</option>)}
    </select></label>}
    {version && version!==index.data?.current && <p role="status">正在查看历史版本，请核对兼容性后再回退。</p>}
    {index.isError || result.isError ? <p role="alert">发行清单不可用，仍可使用纯工具教程。
      <button onClick={()=>index.isError?index.refetch():result.refetch()}>重新加载</button></p>
      : !data ? <p role="status">正在读取发行清单…</p> : <>
        <p>{data.changes} 契约 {data.contract} · {data.profile} · {data.tested_clients.length?data.tested_clients.join('、'):'真实客户端兼容性待验证'}</p>
        <p><a href={folder+'SHA256SUMS'} download>下载 SHA-256 校验清单</a>&emsp;<a href={folder+'manifest.json'}>查看版本清单</a></p>
        <div className="mcp-packages">
          {[...data.packages].sort((a,b)=>Number(b.name==='all')-Number(a.name==='all')).map(pkg=>
            <article key={pkg.name}>
              <a download href={folder+pkg.file}>下载 {labels[pkg.name]} ZIP</a>
              <details><summary>所需工具与权限</summary>
                {Object.entries(pkg.tools).map(([tool,scopes])=><div key={tool}>{tool} · {scopes.join('、')||'按当前授权'}</div>)}
              </details>
              <small>SHA-256</small><code>{pkg.sha256}</code>
            </article>)}
        </div>
      </>}
    <h3>安装、升级和回退</h3>
    <p>下载后用 shasum -a 256 加文件名核对摘要，再解压到空目录。以 Codex 为例，把所需的 quantlab-* 目录放进项目 .agents/skills/，确保目录下直接包含 SKILL.md。重开会话，点名技能并要求只检查工具和权限。</p>
    <p>升级前将原目录备份到技能目录之外，按版本整体替换。回退时可恢复备份，或选择历史版本重新校验安装。卸载只移除本地目录，云端资产与授权保留。前往 <Link to="/settings?tab=mcp">管理 MCP 客户端</Link> 可单独撤权。</p>
  </section>
}

export default function Guide() {
  return <div className="mcp-guide">
    <section className="mcp-intro">
      <h1>接入 QuantLab MCP</h1>
      <p>用自己的客户端校验公式、保存私有策略和分析回测。只使用工具也能完成研究流程。</p>
      <a href="#tools">纯工具教程</a>&emsp;{showDownloads && <a href="#downloads">下载 Skills</a>}
    </section>
    <section>
      <h2>连接与授权</h2>
      <p>在支持 Streamable HTTP 和 OAuth 的客户端添加远程服务。以下是 Codex 配置示例，连接地址使用当前站点，正式环境需 HTTPS。</p>
      <pre>{'[mcp_servers.quantlab]\nurl = "'+window.location.origin+'/mcp"'}</pre>
      <p>在浏览器确认账号、客户端和权限。先选资料与校验，按需增加策略读取、私有保存、回测执行和报告读取。执行前设置任务上限，保存时优先在客户端对话框逐次确认，不支持时使用网页确认。旧授权重新连接并授权后可启用对话框。不要在配置中填写账号密码或令牌。</p>
    </section>
    <section id="tools">
      <h2>纯工具教程</h2>
      <ol>
        <li>调用 capabilities 检查账号、契约与工具。无需 Resources，用 research_guide 读取 syntax、strategy 和 execution 主题，按相同版本用 formula_functions 查函数。</li>
        <li>用 formula_check 校验完整表达式。示例输入<pre>{'{"profile":"tdx_daily_v1","purpose":"selection","text":"CLOSE > 5"}'}</pre>确认校验和编译均通过，尚未检验历史收益。</li>
        <li>核对仓位、买卖、排序、调仓与风控，用 strategy_preview 预览新建私有策略。确认差异后用 strategy_save 提交原 draft、target、digest 和唯一 operation_id，在客户端表单核对并决定。仅当返回 confirm_url 时打开网页确认。拒绝、取消或超时后不要重新提交。用 operation_get 查成功回执，记录策略与版本 ID。</li>
        <li>用 backtest_preview 检查版本、日期、费用和覆盖范围。确认预算后用 backtest_run 提交 preview_id、digest 和新的 operation_id。断线先按原操作号查单，避免重复计费。</li>
        <li>按 job_id 查 backtest_status，完成且报告就绪后读取 backtest_report。需要追溯时按许可用 backtest_details 分页查询。缺失值保留为未知。</li>
      </ol>
    </section>
    {showDownloads && <Downloads/>}
    <section>
      <h2>排查问题</h2>
      <details><summary>连接失败或看不到工具</summary>检查站点是否启用 MCP、地址与 OAuth 回调。401 时重新授权，403 时核对权限和来源。额度不足先查重置时间，不要反复提交。</details>
      <details><summary>技能未加载或版本不匹配</summary>检查解压后是否多套了一层目录，移走重名旧版，重新打开会话。对照清单和 capabilities，缺少工具时停在草稿或只读步骤。</details>
    </section>
  </div>
}
