import { lazy, Suspense } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Card, Flex, Result, Skeleton, Typography } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { useTokenStore } from '@/store/auth'
import { useAdminAccess } from '@/features/mcp/useAdminAccess'
import './admin.css'

const QuotaEditor = lazy(()=>import('@/features/mcp/QuotaAdmin'))

export default function Admin() {
  return <main className="admin-shell"><div className="admin-inner"><AdminContent/></div></main>
}

function AdminContent() {
  const user = useTokenStore(s=>s.userId)
  const access = useAdminAccess()
  const home = useLocation().pathname.replace(/\/$/,'')==='/admin'
  if (access.isPending) return <Skeleton active/>
  if (!access.data || access.isError) return <Result status="403"
    title={access.isError?'暂时无法核实管理权限':'无权访问管理后台'}
    extra={<Link to="/settings">返回个人设置</Link>}/>
  return <>
    <header><Link to="/admin">QuantLab · 管理后台</Link><Link to="/settings">返回个人设置</Link></header>
    <Typography.Title level={2}>{home?'管理后台':'MCP 回测额度'}</Typography.Title>
    {home ? <Link to="/admin/mcp" aria-label="管理回测额度">
      <Card hoverable><Flex align="center" justify="space-between" gap={16}>
        <div><Typography.Title level={4}>管理回测额度</Typography.Title>
          <Typography.Text type="secondary">按注册邮箱查询账号，调整每日上限、暂停新增或恢复默认额度。</Typography.Text></div>
        <RightOutlined/>
      </Flex></Card>
    </Link> : <Suspense fallback={<Skeleton active/>}><QuotaEditor key={user}/></Suspense>}
  </>
}
