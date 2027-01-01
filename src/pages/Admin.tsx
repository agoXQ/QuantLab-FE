import { useContestAdmin } from '@/features/forward/api'
import { useResetAccess } from '@/features/passwordReset/api'
import { lazy, Suspense, useState, useCallback } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Skeleton, Result } from 'antd'
import {
  DashboardOutlined,
  LockOutlined,
  SearchOutlined,
  DatabaseOutlined,
  HomeOutlined,
  CreditCardOutlined,
} from '@ant-design/icons'
import { useTokenStore } from '@/store/auth'
import { useAdminAccess } from '@/features/mcp/useAdminAccess'
import { useSqlAccess } from '@/features/sqlConsole/api'
import { useOpsAccess } from '@/features/ops/api'
import './admin.css'
const QuotaEditor = lazy(() => import('@/features/mcp/QuotaAdmin'))
const SeasonAdmin = lazy(() => import('@/features/forward/SeasonAdmin'))
const ResetAdmin = lazy(() => import('@/features/passwordReset/Admin'))
const Monitor = lazy(() => import('@/features/ops/Monitor'))
const Grafana = lazy(() => import('@/features/ops/Grafana'))
const Logs = lazy(() => import('@/features/ops/Logs'))
export default function Admin() {
  const user = useTokenStore((s) => s.userId)
  return (
    <main className="admin-shell">
      <Content key={user} />
    </main>
  )
}
function Content() {
  const contest = useContestAdmin()
  const reset = useResetAccess()
  const sql = useSqlAccess()
  const quota = useAdminAccess(),
    ops = useOpsAccess()
  const { pathname, state, key } = useLocation()
  const [revoked, setRevoked] = useState(false)
  const deny = useCallback(() => setRevoked(true), [])
  const path = pathname.replace(/\/$/, '')
  const home = path === '/admin',
    seasons = path === '/admin/forward-seasons',
    recovery = path === '/admin/password-reset',
    mcp = path === '/admin/mcp'
  const view = ops.data && !ops.isError && !revoked,
    edit = quota.data && !quota.isError
  const native = useOpsAccess(true, !!view)
  const grafana = path.startsWith('/admin/grafana')
  const canOpen = view && native.data && !native.isError
  if (recovery && reset.error)
    return <Result title="无法确认权限" extra={<button onClick={() => location.reload()}>重试</button>} />
  if (grafana && view && native.isPending) return <Skeleton active />
  if (
    !revoked &&
    (home
      ? !(view || edit || sql.enabled || reset.enabled || contest.allowed) &&
        (ops.isPending || quota.isPending || sql.pending || reset.pending || contest.pending)
      : seasons ? contest.pending : recovery
        ? reset.pending
        : mcp
          ? quota.isPending
          : ops.isPending)
  )
    return <Skeleton active />
  if (
    !(home
      ? view || edit || sql.enabled || reset.enabled || contest.allowed
      : seasons ? contest.allowed : recovery
        ? reset.enabled
        : mcp
          ? edit
          : grafana
            ? canOpen
            : view)
  )
    return <Result status="403" title="无权访问管理后台" extra={<Link to="/settings">返回个人设置</Link>} />
  const links = [
    { url: '/admin', name: '管理首页', icon: <HomeOutlined />, info: '' },
    ...(view
      ? [
          {
            url: '/admin/monitor',
            name: '监控看板',
            icon: <DashboardOutlined />,
            info: '查看服务状态、请求趋势、主机资源和同步进度。',
          },
          {
            url: '/admin/logs',
            name: '日志搜索',
            icon: <SearchOutlined />,
            info: '按关键字、来源或时间定位异常，展开查看日志。',
          },
        ]
      : []),
    ...(sql.enabled
      ? [
          {
            url: '/admin/sql',
            name: 'SQL 控制台',
            icon: <DatabaseOutlined />,
            info: '查询授权数据库，预览并确认数据变更。',
          },
        ]
      : []),
    ...(canOpen
      ? [
          {
            url: '/admin/grafana',
            name: 'Grafana',
            icon: <DashboardOutlined />,
            info: '编辑共享看板，直接查询原始指标和日志。',
          },
        ]
      : []),
    ...(contest.allowed ? [{ url:'/admin/forward-seasons',name:'赛事管理',icon:<DashboardOutlined/>,info:'查看月赛排期，预览并发布人工赛。' }] : []),
    ...(reset.enabled
      ? [
          {
            url: '/admin/password-reset',
            name: '密码重置',
            icon: <LockOutlined />,
            info: '核验用户身份，生成或撤销一次性链接。',
          },
        ]
      : []),
    ...(edit
      ? [
          {
            url: '/admin/mcp',
            name: 'MCP 回测额度',
            icon: <CreditCardOutlined />,
            info: '按注册邮箱查询账号，管理每日回测额度。',
          },
        ]
      : []),
  ]
  const props = { deny, initial: state ?? {} }
  return (
    <>
      <header>
        <Link to="/admin">
          <svg width="33" height="30" viewBox="0 0 36 36" aria-hidden="true">
            <path d="M3 26V15h6v11zm10 0V8h6v18zm10 0V3h6v23z" fill="#24d99a" />
            <path d="M3 31h29l-6-6" fill="none" stroke="#24d99a" strokeWidth="3" />
          </svg>{' '}
          <strong>QuantLab</strong> / 管理后台
        </Link>
        <Link to="/settings">返回个人设置 ↗</Link>
      </header>
      <nav>
        {links.map((l) => (
          <Link key={l.url} aria-current={path === l.url ? 'page' : undefined} to={l.url}>
            {l.icon} {l.name}
          </Link>
        ))}
      </nav>
      <div className="admin-inner">
        <Suspense fallback={<Skeleton active />}>
          {seasons && contest.query.data ? <SeasonAdmin schedule={contest.query.data}/> : recovery ? (
            <ResetAdmin />
          ) : grafana ? (
            <Grafana key={key} standalone={path.endsWith('/open')} />
          ) : mcp ? (
            <>
              <h2>MCP 回测额度</h2>
              <QuotaEditor />
            </>
          ) : path === '/admin/logs' ? (
            <Logs key={key} {...props} />
          ) : (
            <>
              {view ? <Monitor key={key} {...props} home={home} /> : <h1>管理首页</h1>}
              {home && (
                <div className="ops-grid ops-home">
                  {links.slice(1).map((l) => (
                    <Link key={l.url} to={l.url} className="ops-panel">
                      {l.icon}
                      <h2>{l.name}</h2>
                      <p>{l.info}</p>进入{l.name} →
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </Suspense>
      </div>
    </>
  )
}
