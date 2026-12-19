import { recall } from '@/features/research/screening/navigation';
import StockPager from './StockPager';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient, useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Drawer, Empty, Input, Segmented, Skeleton, Space, Typography } from 'antd';
import {
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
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
  resizePage,
  stockSlice,
} from '@/utils/stocks';
import './stockBoard.css';

const { Title, Text } = Typography;
export default function StockBoard() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const returnTo = location.state?.stockQuoteReturn;
  const source =
    typeof returnTo === 'string' && /^\/(?:markets(?:\/|\?|$)|formulas\/screener(?:\?|$))/.test(returnTo)
      ? returnTo
      : '/markets/stocks';
  return code ? (
    <StockDetail code={code} date={params.get('date') ?? undefined} source={source} />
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
  const searching = view === 'market' ? securities.isLoading || search.trim() !== keyword : watchlist.loading;
  const items = view === 'watchlist' ? filters.filtered : uniqueSecurities(securities.data?.pages ?? []);
  return { ...filters, securities, searching, items };
}

function StockDirectory() {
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
              <Link to={stockQuotePath(stock.stock_code, date)} state={{ stockQuoteReturn: directoryPath }}>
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

function useSidebar(origin: ReturnType<typeof stockListOrigin>, batch?: WatchStock[], code?: string) {
  const cache = useQueryClient();
  const list = useStockFilters(origin);
  const { view, keyword, search, watchlist } = list;
  const [position, setPosition] = useState({ page: 1, size: 0 });
  const { page, size } = position;
  const measure = useCallback((next: number) => {
    setPosition((prev) =>
      prev.size === next ? prev : { page: resizePage(prev.page, prev.size, next), size: next },
    );
  }, []);
  const go = (next: number) => setPosition((prev) => ({ ...prev, page: next }));
  const index = batch?.findIndex((stock) => stock.stock_code === code) ?? -1;
  useLayoutEffect(() => {
    if (size && index >= 0) go(Math.floor(index / size) + 1);
  }, [index, size]);
  const ready = !batch && view === 'market' && size > 0 && keyword === search.trim();
  const query = useQuery({
    queryKey: ['stock-sidebar', keyword, page, size],
    queryFn: ({ signal }) =>
      marketApi.securitiesPage({ page, page_size: size, keyword: keyword || undefined }, signal),
    enabled: ready,
    retry: false,
    staleTime: 300_000,
  });
  // Keep the last successful page visible during navigation and on a failed request.
  const [previous, setPrevious] = useState<typeof query.data>();
  const local = stockSlice(batch ?? list.filtered, page, size || 1);
  const current =
    batch || view === 'watchlist'
      ? local
      : ready
        ? (query.data ?? (previous?.page_size === size ? previous : undefined))
        : undefined;
  const pages = size && current ? Math.ceil(current.total / size) : 0;
  useLayoutEffect(() => {
    if (batch) return;
    if (view === 'watchlist') {
      if (size && !watchlist.loading && !watchlist.error && page !== local.page) go(local.page);
    } else if (ready && query.data) {
      // A changed total makes cached pages for this search inconsistent.
      if ((previous && previous.total !== query.data.total) || page > pages) {
        cache.removeQueries({ queryKey: ['stock-sidebar', keyword], type: 'inactive' });
      }
      if (pages > 0 && page > pages) go(pages);
      else setPrevious(query.data);
    }
  }, [
    view,
    page,
    size,
    pages,
    batch,
    local.page,
    ready,
    query.data,
    previous,
    keyword,
    cache,
    watchlist.loading,
    watchlist.error,
  ]);
  function reset() {
    go(1);
    setPrevious(undefined);
  }
  const failed = ready && query.isError;
  return {
    ...list,
    changeView: (next: typeof view) => {
      reset();
      list.changeView(next);
    },
    setSearch: (value: string) => {
      reset();
      list.setSearch(value);
    },
    batch,
    items: current?.items ?? [],
    securities: query,
    searching: !size || (view === 'watchlist' ? watchlist.loading : !current && !failed),
    measure,
    pager: {
      page: current?.page ?? 1,
      pages,
      go,
      busy: query.isFetching && ready,
      retry: failed && current ? () => void query.refetch() : undefined,
    },
  };
}

function StockList({
  list,
  renderRow,
}: {
  list: ReturnType<typeof useStockList> | ReturnType<typeof useSidebar>;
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
              <Button aria-label="重试" size="small" onClick={() => securities.refetch()}>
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

function StockDetail({ code, date, source }: { code: string; date?: string; source: string }) {
  const { state } = useLocation();
  const userId = useTokenStore((s) => s.userId);
  const screenerRunId = state?.screenerRunId;
  const visit = recall(userId, source, screenerRunId);
  const items = visit?.last.data.items;
  const batch = source.startsWith('/formulas/screener')
    ? items?.some((item) => item.stock_code === code)
      ? items
      : []
    : undefined;
  const list = useSidebar(stockListOrigin(source), batch, code);
  const container = useRef<HTMLElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = container.current!;
    const grid = panels.current!;
    const content = node.closest('.app-content');
    const resize = () => {
      // Measure the normal-flow offset even when the outer page has been scrolled.
      const top = grid.getBoundingClientRect().top + window.scrollY + (content?.scrollTop ?? 0);
      grid.style.setProperty('--board-offset', top + 'px');
      const narrow = node.clientWidth < 960;
      setCompact(narrow);
      if (!narrow) setOpen(false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    observer.observe(node.querySelector('.stock-board-nav')!);
    const header = document.querySelector('.public-header, .app-header');
    if (header) observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const sidebar = (
    <aside aria-label="股票列表" className="stock-sidebar">
      {!compact && (
        <div className="stock-sidebar-heading">
          <strong>股票列表</strong>
          <Button
            type="text"
            aria-label="收起股票列表"
            icon={<MenuFoldOutlined />}
            onClick={() => setCollapsed(true)}
          />
        </div>
      )}
      <StockList
        list={list}
        renderRow={(stock) => {
          const current = stock.stock_code === code;
          return (
            <Link
              to={stockQuotePath(stock.stock_code, date)}
              state={{ stockQuoteReturn: source, screenerRunId }}
              aria-current={current ? 'page' : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                if (current) event.preventDefault();
                setOpen(false);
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
  return (
    <section className="stock-board" ref={container}>
      <div className="stock-board-nav">
        <Link className="stock-board-back" to={source} state={{ screenerRunId }}>
          ← 返回{returnLabel(source)}
        </Link>
        {(compact || collapsed) && (
          <Button
            aria-label={compact ? '股票列表' : '展开股票列表'}
            ref={trigger}
            icon={<MenuUnfoldOutlined />}
            onClick={() => (compact ? setOpen(true) : setCollapsed(false))}
          >
            {compact ? '股票列表' : '展开股票列表'}
          </Button>
        )}
      </div>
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
        <StockQuotePanel key={code + ':' + (date ?? '')} code={code} asOfDate={date} />
      </div>
    </section>
  );
}
