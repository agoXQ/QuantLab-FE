import { useLayoutEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import BrandIcon from '@/components/BrandIcon';
import { useTokenStore } from '@/store/auth';
import { useLoginPath } from '@/utils/loginRedirect';
import './public.css';

export default function PublicLayout() {
  const signedIn = useTokenStore((state) => state.isAuthenticated);
  const login = useLoginPath();
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();

  useLayoutEffect(() => {
    if (!hash && navigationType !== 'POP') window.scrollTo(0, 0);
  }, [pathname, hash, navigationType]);

  return (
    <div className="public-shell">
      <header className="public-header">
        <div className="public-header-inner">
          <Link className="public-brand" to="/welcome"><BrandIcon size={32} />QuantLab</Link>
          <nav aria-label="网站导航">
            <NavLink to="/learn">入门教程</NavLink>
            <NavLink to="/mcp">MCP 接入</NavLink>
            <NavLink to="/markets">行情中心</NavLink>
            <NavLink to="/strategies">策略广场</NavLink>
            <NavLink to="/rankings">排行榜</NavLink>
            <NavLink to="/community">社区</NavLink>
          </nav>
          <Link className="public-account" to={signedIn ? '/workspace' : login}>{signedIn ? '进入工作台' : '登录'}</Link>
        </div>
      </header>
      <main className="public-main">
        <Outlet />
      </main>
    </div>
  );
}
