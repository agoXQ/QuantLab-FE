import { RefreshNotice } from '@/components/LoadState';
import { recall, subscribeScreen } from '@/features/research/screening/navigation';
import { useSidebar } from './useSidebar';
import StockPager from './StockPager';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Drawer, Empty, Input, Segmented, Skeleton, Space, Typography } from 'antd';
import {
  LeftOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { marketApi } from '@/api/market';
import RouteButton from '@/components/RouteButton';
import StockQuotePanel from '@/components/StockQuotePanel';
import { useTokenStore } from '@/store/auth';
import { useWatchlist, type WatchStock } from '@/store/watchlist';
import {
  exchangeNames,
  stockQuotePath,
  stockListOrigin,
  uniqueSecurities,
  stockRowCapacity,
  type StockNavigation,
} from '@/utils/stocks';
import './stockBoard.css';

const { Title, Text } = Typography;
export default function StockBoard() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const returnTo = location.state?.stockQuoteReturn;
  const source =
    typeof returnTo === 'string' &&
    !returnTo.includes('/../') &&
    !returnTo.includes('/./') &&
    /^\/(?:markets(?:\/(?:stocks|watchlist|turnover|funds|(?:sectors|etfs)(?:\/(?:[\w.-]|%[0-9a-fA-F]{2})+)?))?|formulas\/screener)(?:\?[^#]*)?$/.test(
      returnTo,
    )
      ? returnTo
      : '/markets/stocks';
  return code ? (
    <StockDetail
      key={source}
      code={code.trim().toUpperCase()}
      date={params.get('date') ?? undefined}
      source={source}
    />
  ) : (
    <StockDirectory />
  );
}

function useStockFilters({ view: initialView, search: initialSearch }: ReturnType<typeof stockListOrigin>) {
  const watchlist = useWatchlist();
  const [view, setView] = useState<'market' | 'watchlist'>(initialView);
  const [search, setSearch] = useState(initialSearch);
  const [keyword, setKeyword] = useState(initialSearch.trim());
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  function changeView(next: typeof view) {
    setView(next);
    setSearch('');
    setKeyword('');
  }
  const filtered =
    view === 'watchlist'
      ? watchlist.items.filter((item) =>
          `${item.stock_code} ${item.stock_name}`.toUpperCase().includes(search.trim().toUpperCase()),
        )
      : [];
  return { keyword, view, search, setSearch, changeView, watchlist, filtered };
}

function useStockList(origin: ReturnType<typeof stockListOrigin>) {
  const filters = useStockFilters(origin);
  const { view, keyword, search, watchlist } = filters;
  const securities = useInfiniteQuery({
    queryKey: ['market-securities-board', keyword],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      marketApi.listSecurities({ limit: 15, keyword: keyword || undefined, cursor: pageParam }),
    getNextPageParam: (page) => (page.cursor?.has_more ? page.cursor.next_cursor : undefined),
    enabled: view === 'market',
    staleTime: 300_000,
  });
  const items = view === 'watchlist' ? filters.filtered : uniqueSecurities(securities.data?.pages ?? []);
  const searching = view === 'market'
    ? search.trim() !== keyword || securities.isPending || (!items.length && securities.fetchStatus !== 'idle')
    : watchlist.loading;
  return { ...filters, securities, searching, items };
}

function StockDirectory() {
  const navigate = useNavigate();
  const location = useLocation();
  const owner = useTokenStore((s) => s.userId);
  const [params] = useSearchParams();
  const signedIn = useTokenStore((state) => state.isAuthenticated);
  const list = useStockList(stockListOrigin('/markets/stocks?' + params));
  const { view, search, watchlist } = list;
  const directoryQuery = new URLSearchParams();
  if (view === 'watchlist') directoryQuery.set('view', view);
  if (search.trim()) directoryQuery.set('q', search.trim());
  const date = params.get('date') ?? undefined;
  if (date) directoryQuery.set('date', date);
  const directoryPath = directoryQuery.size ? `/markets/stocks?${directoryQuery}` : '/markets/stocks';

  const watchButton = (stock: WatchStock) => {
    const saved = watchlist.items.some((item) => item.stock_code === stock.stock_code);
    return (
      <Button
        type="text"
        aria-label={`${saved ? '移出自选' : '加入自选'} ${stock.stock_name}`}
        aria-pressed={saved}
        title={saved ? '移出自选' : '加入自选'}
        icon={saved ? <StarFilled style={{ color: '#f0b90b' }} /> : <StarOutlined />}
        onClick={() => (saved ? watchlist.remove(stock.stock_code) : watchlist.add(stock))}
      />
    );
  };

  return (
    <section className="stock-board">
      <div className="stock-board-heading">
        <div>
          <Title level={2} style={{ margin: 0 }}>
            所有股票
          </Title>
          <Link to={date ? `/markets?date=${encodeURIComponent(date)}` : '/markets'}>返回市场全景</Link>
          <Text type="secondary">查找 A 股、整理自选，查看历史日线。</Text>
        </div>
      </div>
      <Card title="股票列表">
        <StockList
          list={list}
          renderRow={(stock) => (
            <>
              <Link
                to={stockQuotePath(stock.stock_code, date)}
                state={{ stockQuoteReturn: directoryPath, stockQuoteOwner: owner }}
                onClick={(event) => {
                  if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
                    return;
                  if (directoryPath !== location.pathname + location.search)
                    navigate(directoryPath, { replace: true, state: location.state });
                }}
              >
                <span>{stock.stock_name || stock.stock_code}</span>
                <small>
                  {[stock.stock_code, exchangeNames[stock.exchange] ?? stock.exchange, stock.industry]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </Link>
              {watchButton(stock)}
            </>
          )}
        />
        {view === 'watchlist' && (
          <Space direction="vertical" size={10} style={{ marginTop: 12 }}>
            <Text type="secondary">{signedIn ? '自选已关联到当前账号。' : '游客自选保存在当前浏览器。'}</Text>
            {watchlist.items.length > 0 && (
              <RouteButton to={`/formulas/screener?pool=${signedIn ? 'watchlist' : 'guest-watchlist'}`}>
                用自选做公式选股
              </RouteButton>
            )}
          </Space>
        )}
      </Card>
    </section>
  );
}

type Sidebar = ReturnType<typeof useSidebar> & ReturnType<typeof useStockFilters> & { batch?: WatchStock[] };

function StockList({
  list,
  renderRow,
}: {
  list: ReturnType<typeof useStockList> | Sidebar;
  renderRow: (stock: WatchStock) => React.ReactNode;
}) {
  const { view, search, changeView, setSearch, watchlist, securities, searching, items } = list;
  const scroll = useRef<HTMLDivElement>(null);
  const batch = 'batch' in list ? list.batch : undefined;
  const measure = 'measure' in list ? list.measure : undefined;
  useLayoutEffect(() => {
    const area = scroll.current;
    if (!measure || !area) return;
    let timer: number | undefined;
    const fit = () => {
      window.clearTimeout(timer);
      const height = area.getBoundingClientRect().height;
      if (!height) return;
      const count = stockRowCapacity(height);
      area.style.setProperty('--visible-rows', String(count));
      timer = window.setTimeout(() => measure(count), 80);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [measure]);
  return (
    <>
      <div className="stock-list-controls">
        {batch ? (
          <strong>选股结果 · {batch.length} 只</strong>
        ) : (
          <>
            <Segmented<'market' | 'watchlist'>
              block
              aria-label="股票列表范围"
              value={view}
              options={[
                { label: '全部股票', value: 'market' },
                { label: `自选 ${watchlist.items.length}`, value: 'watchlist' },
              ]}
              onChange={changeView}
            />
            <Input
              aria-label="搜索股票"
              placeholder="输入股票代码或名称"
              prefix={<SearchOutlined />}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              allowClear
            />
          </>
        )}
      </div>
      {!batch && !!items.length && !searching && (
        view === 'watchlist' && watchlist.account ? <RefreshNotice query={watchlist.account} /> :
        view === 'market' && 'isFetchingNextPage' in securities &&
          !securities.isFetchingNextPage && !securities.isFetchNextPageError &&
          <RefreshNotice query={securities} />
      )}
      <div className="stock-sidebar-scroll" ref={scroll}>
        {batch && !batch.length ? (
          <Empty description="选股结果已失效，请返回公式选股重新执行。" />
        ) : view === 'watchlist' && watchlist.error ? (
          <Alert
            type="error"
            title="自选加载失败"
            action={
              <Button aria-label="重试" onClick={() => watchlist.refresh()}>
                重试
              </Button>
            }
          />
        ) : searching ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : securities.isError && view === 'market' && !items.length ? (
          <Alert
            type="error"
            showIcon
            title="股票列表加载失败"
            action={
              <Button aria-label="重试" size="small" onClick={() => securities.refetch?.()}>
                重试
              </Button>
            }
          />
        ) : items.length ? (
          <ul className="stock-links">
            {items.map((stock) => (
              <li key={stock.stock_code}>{renderRow(stock)}</li>
            ))}
          </ul>
        ) : (
          <Empty
            description={
              view === 'watchlist' && !search.trim()
                ? '自选暂为空。可从全部股票加入自选。'
                : '没有找到匹配的股票'
            }
          />
        )}
      </div>
      {'pager' in list ? (
        <StockPager
          key={view + ':' + search + ':' + list.pager.page + ':' + list.pager.pages}
          {...list.pager}
        />
      ) : (
        !searching &&
        view === 'market' &&
        list.securities.hasNextPage && (
          <Button
            block
            loading={list.securities.isFetchingNextPage}
            onClick={() => list.securities.fetchNextPage({ cancelRefetch: false })}
          >
            {list.securities.isFetchNextPageError ? '重试加载更多' : '加载更多'}
          </Button>
        )
      )}
    </>
  );
}

function returnLabel(source: string) {
  const path = source.split('?')[0];
  if (path === '/formulas/screener') return '公式选股';
  if (path.startsWith('/markets/sectors/')) return '板块';
  if (path === '/markets/watchlist') return '自选';
  if (path === '/markets/funds') return '资金流向';
  if (path === '/markets/turnover') return '成交额榜';
  if (path === '/markets') return '市场全景';
  return '股票列表';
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

function StockDetail({ code, date, source }: { code: string; date?: string; source: string }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const userId = useTokenStore((s) => s.userId);
  const screenerRunId = state?.screenerRunId;
  const visit = useSyncExternalStore(subscribeScreen, () => recall(userId, source, screenerRunId));
  const batch = source.startsWith('/formulas/screener') ? (visit?.last.data.items ?? []) : undefined;
  // Auth changes can remount the entire application shell. Keep a manually
  // chosen private scope in this history entry, separate from the return URL.
  const savedFilter = state?.stockQuoteFilter;
  const filters = useStockFilters(
    savedFilter && (savedFilter.view === 'market' || savedFilter.view === 'watchlist')
      ? {
          view: savedFilter.view,
          search:
            state.stockQuoteOwner === userId && typeof savedFilter.search === 'string'
              ? savedFilter.search
              : '',
        }
      : stockListOrigin(source),
  );
  const { view, watchlist, search, keyword } = filters;
  const [owner, setOwner] = useState<number | null>(
    state && typeof state === 'object' && 'stockQuoteOwner' in state ? state.stockQuoteOwner : userId,
  );
  const accountChanged = !batch && view === 'watchlist' && owner !== userId;
  const scope = JSON.stringify([source, date, screenerRunId, userId, view, search, !!visit]);
  const container = useRef<HTMLElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const detailState = useCallback(
    (scopeView: typeof view, input: string) => ({
      stockQuoteReturn: source,
      screenerRunId,
      stockQuoteOwner: userId,
      stockQuoteFilter: { view: scopeView, search: input },
    }),
    [source, screenerRunId, userId],
  );
  const select = useCallback(
    (target: string) => {
      setOpen(false);
      setOwner(userId);
      if (target !== code || accountChanged) {
        navigate(stockQuotePath(target, date), {
          replace: true,
          state: detailState(view, search),
        });
      }
    },
    [code, date, navigate, userId, accountChanged, view, search, detailState],
  );
  const settled = search.trim() === keyword;
  const ready = !!batch || (settled && (view === 'market' || (!watchlist.loading && !watchlist.error)));
  const sidebarState = useSidebar({
    scope,
    code,
    keyword,
    ready,
    select,
    local: batch ?? (view === 'watchlist' ? filters.filtered : undefined),
  });
  const list = {
    ...filters,
    ...sidebarState,
    batch,
    changeView: (next: typeof view) => {
      filters.changeView(next);
      setOwner(userId);
      navigate(stockQuotePath(code, date), { replace: true, state: detailState(next, '') });
    },
  };
  const label = batch ? '选股结果' : view === 'watchlist' ? '自选' : '全部股票';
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
    <aside aria-label="股票列表" className="stock-sidebar">
      {!compact && (
        <div className="stock-sidebar-heading">
          <strong>股票列表</strong>
        </div>
      )}
      <StockList
        list={list}
        renderRow={(stock) => {
          const current = stock.stock_code === code;
          return (
            <Link
              to={stockQuotePath(stock.stock_code, date)}
              replace
              state={detailState(view, search)}
              aria-current={current ? 'page' : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                list.choose(stock.stock_code);
              }}
            >
              <span title={stock.stock_name}>{stock.stock_name || stock.stock_code}</span>
              <small>{stock.stock_code}</small>
            </Link>
          );
        }}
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
        state={{ screenerRunId }}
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
        <StockQuotePanel code={code} asOfDate={date} navigation={navigation} />
      </div>
    </section>
  );
}
