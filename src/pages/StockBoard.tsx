import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Drawer } from 'antd';
import { LeftOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { recall, subscribeScreen } from '@/features/research/screening/navigation';
import { validDay } from '@/hooks/stockSeries';
import StockQuotePanel from '@/components/StockQuotePanel';
import { useTokenStore } from '@/store/auth';
import {
  exchangeNames,
  isExchange,
  marketOrigin,
  stockQuotePath,
  stockListOrigin,
  stockReturn,
  type StockNavigation,
} from '@/utils/stocks';
import { filterValue, StockEntry, useStockFilters } from './StockEntry';
import { StockList } from './StockList';
import { useSidebar } from './useSidebar';
import './stockBoard.css';

export default function StockBoard() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const { key, state } = useLocation();
  const owner = useTokenStore((s) => s.userId);
  const requested = params.get('date');
  const date = validDay(requested) ? requested : undefined;
  const raw = state?.stockQuoteReturn;
  const legacy = typeof raw === 'string' && raw.split('?')[0] === '/markets/stocks';
  const directory = !code || state?.stockDirectory === 1 || legacy;
  const source = stockReturn(raw, date, directory);
  if (!code) {
    const path = source.split('?')[0];
    const origin = marketOrigin(path, source.slice(path.length), state);
    return (
      <StockEntry
        key={key + ':' + owner}
        date={date}
        origin={origin}
        back={
          <Link to={source} replace state={{ sectorReturn: origin.sectorReturn, etfIndex: origin.etfIndex }}>
            返回{returnLabel(source)}
          </Link>
        }
      />
    );
  }
  return (
    <StockDetail
      key={JSON.stringify([source, owner, legacy ? raw : null])}
      code={code.trim().toUpperCase()}
      date={date}
      source={source}
      directory={directory}
      initialSource={legacy ? raw : source}
    />
  );
}

function returnLabel(source: string) {
  const [path, query] = source.split('?');
  if (path === '/formulas/screener') return '公式选股';
  if (path.startsWith('/markets/sectors/')) return '板块';
  if (path === '/markets/sectors') return '板块轮动';
  if (path.startsWith('/markets/etfs/')) return 'ETF 详情';
  if (path === '/markets/etfs') return 'ETF 雷达';
  if (path === '/markets/watchlist') return '自选';
  if (path === '/markets/funds') return '资金流向';
  if (path === '/markets/turnover' || new URLSearchParams(query).get('ranking') === 'turnover')
    return '成交额榜';
  return '市场全景';
}

function useStockKeys(previous?: () => void, next?: () => void) {
  useLayoutEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const action = event.key === 'PageUp' ? previous : event.key === 'PageDown' ? next : undefined;
      if (
        !action ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const editing =
        'input,textarea,select,[role=textbox],[role=combobox],[role=spinbutton],.cm-editor,.ant-select';
      const target = event.target instanceof HTMLElement ? event.target : document.activeElement;
      if (target?.closest(editing) || (target instanceof HTMLElement && target.isContentEditable)) return;
      const overlays = document.querySelectorAll<HTMLElement>(
        '[role=dialog],[aria-modal=true],[role=listbox],[role=menu]:not(.ant-menu-root),.ant-dropdown,.ant-popover,.ant-select-dropdown,.ant-picker-dropdown,.ant-drawer-open,dialog[open]',
      );
      if (
        [...overlays].some((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
      )
        return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [previous, next]);
}

function StockDetail({
  code,
  date,
  source,
  directory,
  initialSource,
}: {
  code: string;
  date?: string;
  source: string;
  directory: boolean;
  initialSource: string;
}) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const userId = useTokenStore((s) => s.userId);
  const screenerRunId =
    source.startsWith('/formulas/screener') && typeof state?.screenerRunId === 'string'
      ? state.screenerRunId
      : undefined;
  const visit = useSyncExternalStore(subscribeScreen, () => recall(userId, source, screenerRunId));
  const batch = source.startsWith('/formulas/screener') ? (visit?.last.data.items ?? []) : undefined;
  const saved = state?.stockQuoteFilter;
  const owned = state?.stockQuoteOwner === userId;
  const initial = stockListOrigin(initialSource);
  if (initial.view === 'watchlist' && !owned) initial.search = '';
  const filters = useStockFilters(
    saved?.view === 'market' || saved?.view === 'watchlist'
      ? {
          view: saved.view,
          search: owned && typeof saved.search === 'string' ? saved.search : '',
          exchange: saved.view === 'market' && isExchange(saved.exchange) ? saved.exchange : undefined,
        }
      : initial,
  );
  const { view, watchlist, search, keyword, exchange, settled, filterRevision } = filters;
  const [owner, setOwner] = useState<number | null>(
    state && typeof state === 'object' && 'stockQuoteOwner' in state ? state.stockQuoteOwner : userId,
  );
  const accountChanged = !batch && view === 'watchlist' && owner !== userId;
  const scope = JSON.stringify([source, date, screenerRunId, userId, view, exchange, search, !!visit]);
  const container = useRef<HTMLElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const path = source.split('?')[0];
  const { sectorReturn, etfIndex } = marketOrigin(path, source.slice(path.length), state);
  const detailState = useCallback(
    () => ({
      stockQuoteReturn: source,
      sectorReturn,
      etfIndex,
      screenerRunId,
      stockDirectory: directory ? 1 : undefined,
      stockQuoteOwner: userId,
      stockQuoteFilter: filterValue({ view, exchange, search }),
    }),
    [source, sectorReturn, etfIndex, screenerRunId, directory, userId, view, exchange, search],
  );
  const select = useCallback(
    (target: string) => {
      setOpen(false);
      setOwner(userId);
      if (target !== code || accountChanged)
        navigate(stockQuotePath(target, date), { replace: true, state: detailState() });
    },
    [code, date, navigate, userId, accountChanged, detailState],
  );
  // Replace the current history entry only after the user commits a filter.
  // This keeps a refresh on the same stock and avoids a second auto-selection.
  const committed = useRef(0);
  useEffect(() => {
    if (!settled || committed.current === filterRevision || batch) return;
    committed.current = filterRevision;
    navigate(stockQuotePath(code, date), { replace: true, state: detailState() });
  }, [settled, filterRevision, batch, code, date, navigate, detailState]);

  const list = useSidebar({
    scope,
    code,
    keyword,
    exchange,
    filterRevision,
    select,
    ready: !!batch || (settled && (view === 'market' || (watchlist.known && !watchlist.loading))),
    local: batch ?? (view === 'watchlist' ? filters.filtered : undefined),
  });
  const label = batch
    ? '选股结果'
    : view === 'watchlist'
      ? '自选'
      : exchange
        ? exchangeNames[exchange]
        : '全部股票';
  const note =
    batch && !batch.length
      ? '选股结果已失效，请返回公式选股。'
      : accountChanged
        ? '账号已切换，请从当前自选重新选择。'
        : !batch && view === 'watchlist' && watchlist.error
          ? '自选加载失败，请在列表重试。'
          : list.retry
            ? '名单加载失败，请重试。'
            : list.missing
              ? '当前股票不在名单中，请从列表重新选择。'
              : undefined;
  const previous = accountChanged ? undefined : list.previous;
  const next = accountChanged ? undefined : list.next;
  useStockKeys(open ? undefined : previous, open ? undefined : next);
  useLayoutEffect(() => {
    const node = container.current!;
    const grid = panels.current!;
    const content = node.closest('.app-content');
    const mobile = document.querySelector('.mobile-nav');
    const resize = () => {
      const top = grid.getBoundingClientRect().top + window.scrollY + (content?.scrollTop ?? 0);
      grid.style.setProperty('--board-offset', top + 'px');
      const bottom = mobile?.getBoundingClientRect().height ?? 0;
      grid.style.setProperty('--board-bottom', (bottom ? bottom + 4 : 8) + 'px');
      const narrow = node.clientWidth < 960;
      setCompact(narrow);
      if (!narrow) setOpen(false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    if (mobile) observer.observe(mobile);
    const header = document.querySelector('.public-header, .app-header');
    if (header) observer.observe(header);
    window.visualViewport?.addEventListener('resize', resize);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener('resize', resize);
    };
  }, []);

  const sidebar = (
    <aside
      aria-label="股票列表"
      className="stock-sidebar"
      onKeyDownCapture={(event) => {
        // Select also consumes Escape when the menu is already closed.
        if (
          open &&
          event.key === 'Escape' &&
          event.target instanceof HTMLElement &&
          event.target.closest('.ant-select') &&
          !event.currentTarget.querySelector('[role="combobox"][aria-expanded=true]')
        ) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {!compact && (
        <div className="stock-sidebar-heading">
          <strong>股票列表</strong>
        </div>
      )}
      <StockList
        filters={{
          ...filters,
          changeView: (next) => {
            filters.changeView(next);
            setOwner(userId);
          },
        }}
        list={list}
        batch={batch}
        code={code}
        date={date}
        linkState={detailState()}
      />
    </aside>
  );
  const navigation: StockNavigation = {
    previous,
    next,
    label,
    note,
    position: accountChanged ? 0 : list.position,
    total: list.total,
    retry: list.retry,
    back: (
      <Link
        className="stock-board-back"
        to={source}
        replace={directory}
        state={{ screenerRunId, sectorReturn, etfIndex }}
        aria-label={'返回' + returnLabel(source)}
        title={'返回' + returnLabel(source)}
      >
        <LeftOutlined />
      </Link>
    ),
    list: (
      <Button
        aria-label={compact ? '股票列表' : collapsed ? '展开股票列表' : '收起股票列表'}
        aria-expanded={compact ? open : !collapsed}
        ref={trigger}
        icon={compact || collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
        onClick={() => (compact ? setOpen(true) : setCollapsed(!collapsed))}
      />
    ),
  };
  return (
    <section className="stock-board" ref={container}>
      <div ref={panels} className="stock-board-content" data-split={!compact && !collapsed}>
        {compact ? (
          <Drawer
            title="股票列表"
            placement="left"
            size="min(340px, 92vw)"
            open={open}
            onClose={() => setOpen(false)}
            afterOpenChange={(visible) => {
              if (!visible) trigger.current?.focus();
            }}
            styles={{ body: { padding: 0 } }}
          >
            {sidebar}
          </Drawer>
        ) : (
          <div hidden={collapsed}>{sidebar}</div>
        )}
        <StockQuotePanel code={code} asOfDate={date} watchlist={watchlist} navigation={navigation} />
      </div>
    </section>
  );
}
