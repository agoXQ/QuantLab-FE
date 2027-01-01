import { useContestAdmin } from '@/features/forward/api';
import { useResetAccess } from '@/features/passwordReset/api';
import { useSqlAccess } from '@/features/sqlConsole/api';
import { useOpsAccess } from '@/features/ops/api';
import { useAdminAccess } from '@/features/mcp/useAdminAccess';
import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { clearDrafts, draftGuard, listDrafts } from '@/features/research/editor/draftDb';
import { App, Avatar, Button, Dropdown, Layout, Menu, Skeleton } from 'antd';
import {
  DashboardOutlined,
  ExperimentOutlined,
  FunctionOutlined,
  LockOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SettingOutlined,
  StockOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  TrophyOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { userApi } from '@/api/user';
import { useTokenStore } from '@/store/auth';
import { safeAvatarUrl } from '@/utils/avatar';
import BrandIcon from '@/components/BrandIcon';

const { Header, Sider, Content } = Layout;

const navItems = {
  workspace: { key: '/workspace', icon: <DashboardOutlined />, label: '工作台' },
  markets: { key: '/markets', icon: <StockOutlined />, label: '行情中心' },
  strategies: { key: '/strategies', icon: <ExperimentOutlined />, label: '策略中心' },
  trainings: { key: '/trainings', icon: <ThunderboltOutlined />, label: 'K 线训练' },
  community: { key: '/community', icon: <TeamOutlined />, label: '社区' },
  rankings: { key: '/rankings', icon: <TrophyOutlined />, label: '排行榜' },
  learn: { key: '/learn', icon: <FunctionOutlined />, label: '入门教程' },
};
const menuItems = Object.values(navItems);
const forwardLink = { key: "/forward", icon: <StockOutlined />, label: "策略模拟盘" };
if (import.meta.env.VITE_FORWARD_ENABLED === "true") menuItems.splice(3, 0, forwardLink);

const switcherLinks = [
  navItems.workspace,
  { ...navItems.markets, label: '行情' },
  navItems.strategies,
  ...(import.meta.env.VITE_FORWARD_ENABLED === "true" ? [forwardLink] : []),
  { ...navItems.trainings, label: '训练' },
  navItems.community,
  { ...navItems.rankings, label: '排行' },
  { ...navItems.learn, label: '教程' },
];

const sectionLabels: Record<string, string> = {
  '/markets': '市场全景',
  '/markets/funds': '资金流向',
  '/markets/turnover': '成交额榜',
  '/markets/sectors': '板块轮动',
  '/markets/watchlist': '自选监控',
  '/markets/etfs': 'ETF 雷达',
  '/markets/stocks': '所有股票',
  '/formulas': '公式库',
  '/formulas/screener': '公式选股',
  '/formulas/sandbox': '公式试验台',
  '/settings': '设置',
};

function matches(pathname: string, key: string) {
  return pathname === key || pathname.startsWith(key + '/');
}

function FeatureLinks({
  selectedKey,
  label,
  className,
}: {
  selectedKey?: string;
  label?: string;
  className: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = track.current;
    const selected = strip?.querySelector('[aria-current="page"]');
    if (!strip?.clientWidth || !selected) return;
    const view = strip.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.left < view.left) strip.scrollLeft -= view.left - item.left;
    else if (item.right > view.right - 6) strip.scrollLeft += item.right - view.right + 6;
  }, [selectedKey]);

  return (
    <div
      ref={track}
      className={`feature-links ${className}`}
      role={label ? 'navigation' : undefined}
      aria-label={label}
    >
      {switcherLinks.map((item) => (
        <Link
          key={item.key}
          to={item.key}
          aria-label={item.label}
          aria-current={selectedKey === item.key ? 'page' : undefined}
        >
          {item.icon}
          <span>{item.label}</span>
        </Link>
      ))}
    </div>
  );
}

function ResearchSwitcher() {
  const { pathname, search } = useLocation();
  const [researchSearch, setResearchSearch] = useState('');
  useLayoutEffect(() => {
    if (pathname === '/strategies') setResearchSearch(search);
  }, [pathname, search]);

  const formulas = matches(pathname, '/formulas');
  return (
    <nav className="research-switcher" aria-label="研究模块切换">
      <Link to={'/strategies' + researchSearch} aria-current={!formulas ? 'page' : undefined}>
        策略研究
      </Link>
      <Link to="/formulas" aria-current={formulas ? 'page' : undefined}>
        公式库
      </Link>
    </nav>
  );
}

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { pathname, hash, state } = useLocation();
  const navigationType = useNavigationType();
  const { userId, logout } = useTokenStore();
  const { modal } = App.useApp();
  async function signOut() {
    if (!userId) return;
    const finish = async () => {
      if (useTokenStore.getState().userId !== userId) return;
      try {
        await clearDrafts(userId);
      } catch {
        modal.confirm({
          title: '本机草稿未清除',
          content: '存储不可用，退出后将再次尝试清除。公共设备请清理站点数据。',
          cancelText: '返回重试',
          okText: '仍然退出',
          onOk: () => {
            if (useTokenStore.getState().userId === userId) {
              logout();
              navigate('/welcome');
            }
          },
        });
        return;
      }
      if (useTokenStore.getState().userId !== userId) return;
      draftGuard.cleared = userId;
      logout();
      navigate('/welcome');
    };
    const rows = await listDrafts(userId).catch(() => null);
    if (!rows || rows.length || draftGuard.dirty)
      modal.confirm({
        title: '退出并清除本机草稿？',
        content: '未保存到服务器的内容将被清除。',
        okText: '确认退出',
        cancelText: '继续使用',
        onOk: finish,
      });
    else await finish();
  }
  const { data: currentUser } = useQuery({
    queryKey: ['user', userId],
    queryFn: () => userApi.getUser(userId!),
    enabled: !!userId,
  });
  const admin = useAdminAccess();
  const ops = useOpsAccess();
  const sql = useSqlAccess();
  const reset = useResetAccess();
  const contest = useContestAdmin();
  const profilePath = `/u/${userId}`;
  const research = ['/strategies', '/formulas', '/portfolios', '/backtests'].some((path) =>
    matches(pathname, path),
  );
  const selected = research ? navItems.strategies : menuItems.find(({ key }) => matches(pathname, key));
  const selectedKey = selected?.key;
  const section = /^\/markets\/\d{6}(?:\/|$)/.test(pathname)
    ? '个股行情'
    : (sectionLabels[pathname] ?? (matches(pathname, '/u') ? '个人主页' : (selected?.label ?? '工作台')));

  useLayoutEffect(() => {
    if (!state?.keepStrategyScroll && !hash && navigationType !== 'POP') window.scrollTo(0, 0);
  }, [pathname, hash, navigationType, state?.keepStrategyScroll]);

  return (
    <Layout className="app-shell">
      <Sider className="desktop-sidebar" trigger={null} collapsible collapsed={collapsed} width={208}>
        <Link to="/workspace" className="app-desktop-brand">
          <BrandIcon size={28} />
          {!collapsed && <strong>QuantLab</strong>}
        </Link>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={selectedKey ? [selectedKey] : []}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
        />
      </Sider>
      <Layout className="app-main-layout">
        <Header className="app-header">
          <Button
            type="text"
            className="app-sidebar-toggle"
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed((value) => !value)}
          />
          <div className="app-mobile-context">
            <Link to="/workspace" aria-label="QuantLab 工作台">
              <BrandIcon size={26} />
            </Link>
            {!research && <span>{section}</span>}
          </div>
          {research && <ResearchSwitcher key={userId} />}
          {collapsed && !research && (
            <FeatureLinks selectedKey={selectedKey} label="顶部功能切换" className="desktop-feature-links" />
          )}
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{
              items: [
                {
                  key: 'profile',
                  icon: <UserOutlined />,
                  label: '个人主页',
                  onClick: () => navigate(profilePath),
                },
                {
                  key: 'settings',
                  icon: <SettingOutlined />,
                  label: '设置',
                  onClick: () => navigate('/settings'),
                },
                ...((admin.data && !admin.isError) || (ops.data && !ops.isError) || sql.enabled || reset.enabled || contest.allowed ? [{
                  key: 'admin',
                  icon: <LockOutlined />,
                  label: '管理后台',
                  onClick: () => navigate('/admin'),
                }] : []),
                { type: 'divider' as const },
                { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: signOut },
              ],
            }}
          >
            <Button
              type="text"
              className="app-account-toggle"
              aria-label="账户菜单"
              icon={<Avatar size={30} src={safeAvatarUrl(currentUser?.avatar)} icon={<UserOutlined />} />}
            />
          </Dropdown>
        </Header>
        <Content className="app-content">
          <Suspense fallback={
            <div role="status">
              <p>正在加载{section}…</p>
              <Skeleton active paragraph={{ rows: 6 }} />
            </div>
          }>
            <Outlet />
          </Suspense>
        </Content>
      </Layout>
      <nav className="mobile-nav" aria-label="常用功能">
        <FeatureLinks selectedKey={selectedKey} className="mobile-feature-links" />
      </nav>
    </Layout>
  );
}
