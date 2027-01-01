import { clearDrafts, draftGuard, transfer } from '@/features/research/editor/draftDb';
import { lazy, Suspense } from 'react';
import {
  createBrowserRouter,
  RouterProvider,
  Routes,
  Route,
  Navigate,
  Outlet,
  useLocation,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider, App as AntdApp, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { quantlabTheme } from '@/theme';
import AppLayout from '@/components/AppLayout';
import ErrorBoundary from '@/components/ErrorBoundary';
import Login from '@/pages/Login';
import PublicLayout from '@/components/PublicLayout';
import { useLoginPath } from '@/utils/loginRedirect';
import { useTokenStore } from '@/store/auth';

// Route-level code splitting keeps echarts / antd heavy views out of the
// initial bundle. The shell (layout + login) stays eager for fast first paint.
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const StockBoard = lazy(() => import('@/pages/StockBoard'));
const MarketCenter = lazy(() => import('@/pages/MarketCenter'));
const StrategyList = lazy(() => import('@/pages/StrategyList'));
const StrategyDetail = lazy(() => import('@/pages/StrategyDetail'));
const Forward = lazy(() => import("@/features/forward/Forward"));
const forwardEnabled = import.meta.env.VITE_FORWARD_ENABLED === "true";
const StrategyEditor = lazy(() => import('@/pages/StrategyEditor'));
const Rankings = lazy(() => import('@/pages/Rankings'));
import {legacy} from '@/features/research/hub';
const Trainings = lazy(() => import('@/pages/Trainings'));
const TrainingRecordDetail = lazy(() => import('@/pages/TrainingRecordDetail'));
const Community = lazy(() => import('@/pages/Community'));
const CommunityDetail = lazy(() => import('@/pages/CommunityDetail'));
const BacktestCreate = lazy(() => import('@/pages/BacktestCreate'));
const BacktestDetail = lazy(() => import('@/pages/BacktestDetail'));
const PortfolioEditor=lazy(()=>import('@/pages/PortfolioEditor'));
const PortfolioDetail = lazy(() => import('@/pages/PortfolioDetail'));
const Profile = lazy(() => import('@/pages/Profile'));
const Settings = lazy(() => import('@/pages/Settings'));
const FormulaWorkshop = lazy(() => import('@/pages/FormulaWorkshop'));
const FormulaSandbox = lazy(() => import('@/pages/FormulaSandbox'));
const FormulaScreener = lazy(() => import('@/pages/FormulaScreener'));
const MCPGuide = lazy(() => import("@/features/mcp/Guide"));
const SqlConsole = lazy(() => import("@/features/sqlConsole/ConsolePage"));
const Admin = lazy(() => import("@/pages/Admin"));
const Confirm = lazy(() => import("@/features/mcp/Confirm"));
const VersionReview = lazy(() => import("@/features/mcp/VersionReview"));
function StrategyRoute() {
  const params = new URLSearchParams(useLocation().search);
  return params.has("version_id") ? <VersionReview version={params.get("version_id") ?? ""} /> : <StrategyEditor />;
}
const Authorize = lazy(() => import("@/features/mcp/Authorize"));
const Welcome = lazy(() => import('@/pages/Welcome'));
const Learn = lazy(() => import('@/pages/Learn'));
const NotFound = lazy(() => import('@/pages/NotFound'));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function Protected({ children }: { children: React.ReactNode }) {
  const isAuth = useTokenStore((s) => s.isAuthenticated);
  const login = useLoginPath();
  return isAuth ? <>{children}</> : <Navigate to={login} replace />;
}

function Home() {
  const isAuth = useTokenStore((s) => s.isAuthenticated);
  return isAuth ? <Navigate to="/workspace" replace /> : <Welcome />;
}

function BrowseLayout() {
  const isAuth = useTokenStore((s) => s.isAuthenticated);
  return isAuth ? <AppLayout /> : <PublicLayout />;
}

function PageFallback() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 320 }}>
      <div role="status"><Spin /> QuantLab · 正在加载页面…</div>
    </div>
  );
}

function AppRoutes() {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/settings/mcp" element={<Navigate replace to="/settings?tab=mcp" />} />
          {forwardEnabled && <Route path="/admin/forward-seasons" element={<Protected><Admin /></Protected>} />}
          <Route path="/admin/password-reset" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/sql" element={<Protected><SqlConsole /></Protected>} />
          <Route path="/admin" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/monitor" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/logs" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/grafana" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/grafana/open" element={<Protected><Admin /></Protected>} />
          <Route path="/admin/mcp" element={<Protected><Admin /></Protected>} />
          <Route path="/mcp/confirm/:id" element={<Protected><Confirm /></Protected>} />
          <Route path="/mcp/authorize/:id" element={<Protected><Authorize /></Protected>} />
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/mcp" element={<MCPGuide />} />
            <Route path="/welcome" element={<Welcome />} />
          </Route>
          <Route element={<BrowseLayout />}>
            <Route path="/learn" element={<Learn />} />
            <Route path="/learn/:topic" element={<Learn />} />
            <Route path="/markets" element={<MarketCenter view="overview" />} />
            <Route path="/markets/turnover" element={<MarketCenter view="turnover" />} />
            <Route path="/markets/funds" element={<MarketCenter view="funds" />} />
            <Route path="/markets/sectors" element={<MarketCenter view="sectors" />} />
            <Route path="/markets/sectors/:code" element={<MarketCenter view="sector" />} />
            <Route path="/markets/watchlist" element={<MarketCenter view="watchlist" />} />
            <Route path="/markets/etfs" element={<MarketCenter view="etfs" />} />
            <Route path="/markets/etfs/:code" element={<MarketCenter view="etf" />} />
            <Route path="/markets/stocks" element={<StockBoard />} />
            <Route path="/markets/:code" element={<StockBoard />} />
            <Route path="/strategies" element={<StrategyList />} />
            <Route path="/strategies/:id" element={<StrategyDetail />} />
            <Route path="/rankings" element={<Rankings />} />
            {forwardEnabled && <Route path="/forward/arena" element={<Forward view="arena" />} />}
            <Route path="/community" element={<Community />} />
            <Route path="/community/:id" element={<CommunityDetail />} />
            <Route
              element={
                <Protected>
                  <Outlet />
                </Protected>
              }
            >
              <Route path="/workspace" element={<Dashboard />} />
              {forwardEnabled && <Route path="/forward" element={<Forward view="account" />} />}
              {forwardEnabled && <Route path="/forward/new" element={<Forward view="new" />} />}
              <Route path="/strategies/new" element={<StrategyEditor />} />
              <Route path="/strategies/:id/edit" element={<StrategyRoute />} />
              <Route path="/strategies/:id/backtest" element={<BacktestCreate />} />
              <Route path="/backtests" element={<Navigate replace to={legacy("backtests",location.search)}/>} />
              <Route path="/backtests/:id" element={<BacktestDetail />} />
              <Route path="/trainings" element={<Trainings />} />
              <Route path="/trainings/records/:sessionId" element={<TrainingRecordDetail />} />
              <Route path="/portfolios" element={<Navigate replace to={legacy("portfolios",location.search)}/>} />
              <Route path="/portfolios/new" element={<PortfolioEditor />} />
<Route path="/portfolios/:id/edit" element={<PortfolioEditor />} />
<Route path="/portfolios/:id" element={<PortfolioDetail />} />
              <Route path="/u/:id" element={<Profile />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/formulas" element={<FormulaWorkshop />} />
              <Route path="/formulas/sandbox" element={<FormulaSandbox />} />
              <Route path="/formulas/screener" element={<FormulaScreener />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

useTokenStore.subscribe((state, previous) => {
  if (!previous.userId || state.userId === previous.userId) return;
  void fetch('/api/v1/admin/grafana/sessions/revoke', {
    method: 'POST', referrerPolicy: 'strict-origin', keepalive: true, body: '{}',
    headers: { 'Content-Type': 'application/json', 'X-QuantLab-Control': '1' },
  }).catch(() => undefined);
  queryClient.clear();
  transfer.clear();
  draftGuard.dirty = false;
  if (draftGuard.cleared !== previous.userId)
    void clearDrafts(previous.userId).catch(() => {
      /* pending flag checked before next read */
    });
  draftGuard.cleared = 0;
});
window.addEventListener('storage', (event) => {
  if (event.key !== null && event.key !== 'quantlab-auth') return;
  if (!event.newValue && useTokenStore.getState().userId) {
    useTokenStore.getState().logout();
    return;
  }
  const current = useTokenStore.getState().userId;
  if (current && current !== JSON.parse(event.newValue || 'null')?.state?.userId) {
    void useTokenStore.persist.rehydrate();
  }
});
const router = createBrowserRouter([{ path: '*', element: <AppRoutes /> }]);
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider theme={quantlabTheme} locale={zhCN}>
        <AntdApp>
          {/* Switch to the fallback when navigation is accepted, not while a draft is blocking it. */}
          <RouterProvider router={router} useTransitions={false} />
        </AntdApp>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
