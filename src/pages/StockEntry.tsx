import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, Select, Skeleton } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { marketApi, type StockExchange } from '@/api/market';
import RouteButton from '@/components/RouteButton';
import { useTokenStore } from '@/store/auth';
import { useWatchlist } from '@/store/watchlist';
import {
  exchangeNames,
  filterWatchlist,
  isExchange,
  stockListOrigin,
  stockQuotePath,
  type StockFilter,
} from '@/utils/stocks';

type Scope = StockExchange | 'market' | 'watchlist';
export function useStockFilters(initial: ReturnType<typeof stockListOrigin>, entry = false) {
  const [filter, update] = useState(initial);
  const [revision, revise] = useState(0);
  const [keyword, commit] = useState(initial.search.trim());
  const [composing, compose] = useState(false);
  const { view, search } = filter;
  const watchlist = useWatchlist(undefined, { fresh: entry && view === 'watchlist' });
  useEffect(() => {
    if (composing || search.trim() === keyword) return;
    const timer = setTimeout(() => commit(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [composing, search, keyword]);

  function setSearch(value: string) {
    if (filter.search === value) return;
    update({ ...filter, search: value });
    if (!value.trim() || (!entry && view === 'watchlist')) commit(value.trim());
    revise((n) => n + 1);
  }
  function changeView(next: Scope) {
    if (!filter.invalid && next === (filter.exchange ?? view)) return;
    update(isExchange(next) ? { view: 'market', exchange: next, search: '' } : { view: next, search: '' });
    compose(false);
    commit('');
    revise((n) => n + 1);
  }
  return {
    ...filter,
    filterRevision: revision,
    setSearch,
    changeView,
    compose,
    watchlist,
    keyword,
    settled: !composing && search.trim() === keyword,
    filtered: view === 'watchlist' ? filterWatchlist(watchlist.items, search) : [],
  };
}

type Filters = ReturnType<typeof useStockFilters>;
export function filterValue({ view, search, exchange }: StockFilter): StockFilter {
  return exchange ? { view, search, exchange } : { view, search };
}

export function StockControls({ filters }: { filters: Filters }) {
  const { view, search, changeView, setSearch, exchange, watchlist, invalid } = filters;
  const count = watchlist.known ? watchlist.items.length : watchlist.error ? '不可用' : '…';
  return (
    <div className="stock-list-controls">
      <Select<Scope>
        aria-label="股票范围"
        placeholder="选择股票范围"
        showSearch={false}
        virtual={false}
        value={invalid ? undefined : (exchange ?? view)}
        options={[
          { label: '全部股票', value: 'market' },
          { label: '自选 ' + count, value: 'watchlist' },
          { label: '上交所', value: 'SSE' },
          { label: '深交所', value: 'SZSE' },
          { label: '北交所', value: 'BSE' },
        ]}
        onChange={changeView}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.querySelector('[aria-expanded=true]'))
            event.stopPropagation();
        }}
      />
      <Input
        aria-label="搜索股票"
        placeholder="输入股票代码或名称"
        prefix={<SearchOutlined />}
        value={search}
        allowClear
        disabled={invalid}
        onChange={(event) => setSearch(event.target.value)}
        onCompositionStart={() => filters.compose(true)}
        onCompositionEnd={(event) => {
          filters.compose(false);
          setSearch(event.currentTarget.value);
        }}
      />
    </div>
  );
}

export function WatchPool({ filters }: { filters: Filters }) {
  const { watchlist } = filters;
  if (filters.view !== 'watchlist') return null;
  return (
    <div className="stock-watch-pool">
      <span>{watchlist.signedIn ? '自选已关联到当前账号。' : '游客自选保存在当前浏览器。'}</span>
      {watchlist.items.length > 0 && (
        <RouteButton
          size="small"
          to={'/formulas/screener?pool=' + (watchlist.signedIn ? 'watchlist' : 'guest-watchlist')}
        >
          用自选做公式选股
        </RouteButton>
      )}
    </div>
  );
}

export function emptyLabel({ view, search, exchange }: StockFilter) {
  if (search.trim()) return '没有找到匹配的股票';
  if (view === 'watchlist') return '自选暂为空。可从全部股票加入自选。';
  return exchange ? exchangeNames[exchange] + '暂无股票' : '暂无股票';
}

function entryURL({ view, exchange, search }: StockFilter, date?: string) {
  const query = new URLSearchParams();
  if (view === 'watchlist') query.set('view', view);
  if (exchange) query.set('exchange', exchange);
  if (search.trim()) query.set('q', search.trim());
  if (date) query.set('date', date);
  return '/markets/stocks' + (query.size ? '?' + query : '');
}

export function StockEntry({
  date,
  origin,
  back,
}: {
  date?: string;
  origin: { stockQuoteReturn: string };
  back: React.ReactNode;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const owner = useTokenStore((s) => s.userId);
  const filters = useStockFilters(stockListOrigin('/markets/stocks' + location.search), true);
  const { view, keyword, settled, exchange, invalid, watchlist, filtered, filterRevision } = filters;
  const personal = view === 'watchlist';
  const first = useQuery({
    queryKey: ['first-security', location.key, owner, exchange, keyword, filterRevision],
    enabled: !personal && !invalid && settled && !filterRevision,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      await Promise.resolve();
      signal.throwIfAborted();
      const page = await marketApi.securitiesPage(
        { page: 1, page_size: 1, exchange, keyword: keyword || undefined },
        signal,
      );
      return page.items[0] ?? null;
    },
  });
  const pending =
    !invalid &&
    (!!filterRevision ||
      !settled ||
      (personal ? watchlist.loading || watchlist.fetching : first.isPending || first.isFetching));
  const candidate = personal ? filtered[0] : first.data;
  const failed =
    !invalid &&
    !pending &&
    ((personal ? watchlist.error : first.isError) || (!!candidate && !/^\d{6}$/.test(candidate.stock_code)));
  const code = !invalid && !pending && !failed ? candidate?.stock_code : undefined;
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || !settled || invalid || useTokenStore.getState().userId !== owner) return;
    if (filterRevision) {
      // The recovery form changes the entry URL. The new visit owns its read and selection.
      sent.current = true;
      navigate(entryURL(filters, date), { replace: true, state: origin });
    } else if (code) {
      sent.current = true;
      navigate(stockQuotePath(code, date), {
        replace: true,
        state: {
          ...origin,
          stockDirectory: 1,
          stockQuoteOwner: owner,
          stockQuoteFilter: filterValue(filters),
        },
      });
    }
  }, [code, date, settled, invalid, filterRevision, filters, navigate, origin, owner]);

  const reason = invalid
    ? '股票范围无效，请重新选择'
    : failed
      ? personal
        ? '自选加载失败'
        : '股票列表加载失败'
      : emptyLabel(filters);
  return (
    <section className="stock-board stock-entry" aria-label="股票列表">
      {(pending && !filterRevision) || code ? (
        <Skeleton active paragraph={{ rows: 3 }} />
      ) : (
        <div className="stock-entry-result">
          <StockControls filters={filters} />
          <WatchPool filters={filters} />
          <p role={failed || invalid ? 'alert' : 'status'}>{pending ? '正在查找股票…' : reason}</p>
          <div>
            {back}
            {!pending && !invalid && !failed && keyword && (
              <Button onClick={() => filters.setSearch('')}>清空搜索</Button>
            )}
            {!pending && !invalid && (failed || (!keyword && !personal)) && (
              <Button
                aria-label="重试"
                onClick={() =>
                  personal
                    ? void watchlist.refresh({ cancelRefetch: false })
                    : void first.refetch({ cancelRefetch: false })
                }
              >
                重试
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
