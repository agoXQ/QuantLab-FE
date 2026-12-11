import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Input, Segmented, Skeleton, Space, Typography } from 'antd';
import { SearchOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { marketApi } from '@/api/market';
import RouteButton from '@/components/RouteButton';
import StockQuotePanel from '@/components/StockQuotePanel';
import { useTokenStore } from '@/store/auth';
import { useWatchlist, type WatchStock } from '@/store/watchlist';
import { exchangeNames, stockQuotePath } from '@/utils/stocks';
import './stockBoard.css';

const { Title, Text } = Typography;
export default function StockBoard() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const returnTo = location.state?.stockQuoteReturn;
  const source = typeof returnTo === 'string' && /^\/(?:markets(?:\/|\?|$)|formulas\/screener(?:\?|$))/.test(returnTo)
    ? returnTo
    : '/markets/stocks';
  return code ? (
    <section className="stock-board">
      <Link className="stock-board-back" to={source}>{source.startsWith('/formulas/screener') ? '← 返回公式选股' : source.startsWith('/markets/sectors/') ? '← 返回板块' : source.startsWith('/markets/watchlist') ? '← 返回自选' : source.startsWith('/markets/funds') ? '← 返回资金流向' : source.startsWith('/markets/turnover') ? '← 返回成交额榜' : source === '/markets' || source.startsWith('/markets?') ? '← 返回市场全景' : '← 返回股票列表'}</Link>
      <StockQuotePanel key={code + ':' + (params.get('date') ?? '')} code={code} asOfDate={params.get('date')} />
    </section>
  ) : <StockDirectory />;
}

function StockDirectory() {
  const [params] = useSearchParams();
  const initialSearch = params.get('q') ?? '';
  const signedIn = useTokenStore((state) => state.isAuthenticated);
  const watchlist = useWatchlist();
  const [view, setView] = useState<'market' | 'watchlist'>(params.get('view') === 'watchlist' ? 'watchlist' : 'market');
  const [search, setSearch] = useState(initialSearch);
  const [keyword, setKeyword] = useState(initialSearch.trim());
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const securities = useInfiniteQuery({
    queryKey: ['market-securities-board', keyword],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => marketApi.listSecurities({ limit: 15, keyword: keyword || undefined, cursor: pageParam }),
    getNextPageParam: (page) => page.cursor?.has_more ? page.cursor.next_cursor : undefined,
    enabled: view === 'market',
    staleTime: 300_000,
  });
  const searching = view === 'market' ? securities.isLoading || search.trim() !== keyword : watchlist.loading;
  const items = view === 'watchlist'
    ? watchlist.items.filter((item) => `${item.stock_code} ${item.stock_name}`.toUpperCase().includes(search.trim().toUpperCase()))
    : securities.data?.pages.flatMap((page) => page.items) ?? [];
  const directoryQuery = new URLSearchParams();
  if (view === 'watchlist') directoryQuery.set('view', view);
  if (search.trim()) directoryQuery.set('q', search.trim());
  const date = params.get('date') ?? undefined;
  if (date) directoryQuery.set('date', date);
  const directoryPath = directoryQuery.size ? `/markets/stocks?${directoryQuery}` : '/markets/stocks';

  const watchButton = (stock: WatchStock) => {
    const saved = watchlist.items.some((item) => item.stock_code === stock.stock_code);
    return <Button
      type="text"
      aria-label={`${saved ? '移出自选' : '加入自选'} ${stock.stock_name}`}
      aria-pressed={saved}
      title={saved ? '移出自选' : '加入自选'}
      icon={saved ? <StarFilled style={{ color: '#f0b90b' }} /> : <StarOutlined />}
      onClick={() => saved ? watchlist.remove(stock.stock_code) : watchlist.add(stock)}
    />;
  };

  return (
    <section className="stock-board">
      <div className="stock-board-heading">
        <div>
          <Title level={2} style={{ margin: 0 }}>所有股票</Title>
          <Link to={date ? `/markets?date=${encodeURIComponent(date)}` : '/markets'}>返回市场全景</Link>
          <Text type="secondary">查找 A 股、整理自选，查看历史日线。</Text>
        </div>
      </div>
      <Card title="股票列表">
        <div className="stock-list-controls">
          <Segmented<'market' | 'watchlist'> block aria-label="股票列表范围" value={view}
            options={[{ label: '全部股票', value: 'market' }, { label: `自选 ${watchlist.items.length}`, value: 'watchlist' }]}
            onChange={(next) => { setView(next); setSearch(''); setKeyword(''); }} />
          <Input aria-label="搜索股票" placeholder="输入股票代码或名称" prefix={<SearchOutlined />}
            value={search} onChange={(event) => setSearch(event.target.value)} allowClear />
        </div>
        {view === 'watchlist' && watchlist.error ? <Alert type="error" title="自选加载失败" action={<Button onClick={() => watchlist.refresh()}>重试</Button>} /> : searching ? <Skeleton active paragraph={{ rows: 4 }} /> : securities.isError && view === 'market' && !items.length ? (
          <Alert type="error" showIcon title="股票列表加载失败" action={<Button size="small" onClick={() => securities.refetch()}>重试</Button>} />
        ) : items.length ? (
          <ul className="stock-links">
            {items.map((stock) => (
              <li key={stock.stock_code}>
                <Link to={stockQuotePath(stock.stock_code, date)} state={{ stockQuoteReturn: directoryPath }}>
                  <span>{stock.stock_name || stock.stock_code}</span>
                  <small>{[stock.stock_code, exchangeNames[stock.exchange] ?? stock.exchange, stock.industry].filter(Boolean).join(' · ')}</small>
                </Link>
                {watchButton(stock)}
              </li>
            ))}
          </ul>
        ) : <Empty description={view === 'watchlist' && !search.trim() ? '自选暂为空。可从全部股票加入自选。' : '没有找到匹配的股票'} />}
        {!searching && view === 'market' && securities.hasNextPage && (
          <Button block loading={securities.isFetchingNextPage} onClick={() => securities.fetchNextPage()}>
            {securities.isFetchNextPageError ? '重试加载更多' : '加载更多'}
          </Button>
        )}
        {view === 'watchlist' && <Space direction="vertical" size={10} style={{ marginTop: 12 }}>
          <Text type="secondary">{signedIn ? '自选已关联到当前账号。' : '游客自选保存在当前浏览器。'}</Text>
          {watchlist.items.length > 0 && <RouteButton to={`/formulas/screener?pool=${signedIn ? 'watchlist' : 'guest-watchlist'}`}>用自选做公式选股</RouteButton>}
        </Space>}
      </Card>
    </section>
  );
}
