import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Empty, Popover, Skeleton } from 'antd';
import { InfoCircleOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { RefreshNotice } from '@/components/LoadState';
import type { WatchStock } from '@/store/watchlist';
import { exchangeNames, stockQuotePath, stockRowCapacity } from '@/utils/stocks';
import { emptyLabel, StockControls, WatchPool, type useStockFilters } from './StockEntry';
import type { useSidebar } from './useSidebar';
import StockPager from './StockPager';

type ListProps = {
  filters: ReturnType<typeof useStockFilters>;
  list: ReturnType<typeof useSidebar>;
  batch?: WatchStock[];
  code: string;
  date?: string;
  linkState: object;
};

function StockRow({ stock, code, date, batch, filters, list, linkState }: ListProps & { stock: WatchStock }) {
  const { stock_code: id, stock_name: name, exchange, industry } = stock;
  const { watchlist } = filters;
  const star = watchlist.star(id);
  const label = name && name !== id ? name : '';
  const meta = batch ? '' : [exchangeNames[exchange] ?? exchange, industry].filter(Boolean).join(' · ');
  const anchor = useRef<HTMLAnchorElement>(null);
  const info = useRef<HTMLButtonElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const link = anchor.current!;
    const observer = new ResizeObserver(() => {
      // Include the space occupied by the optional info button to avoid a feedback loop.
      const extra = info.current?.offsetWidth ?? 0;
      setTruncated([...link.children].some((el) => el.scrollWidth > el.clientWidth + extra));
    });
    observer.observe(link);
    return () => observer.disconnect();
  }, [label, meta]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      info.current?.focus();
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [open]);
  return (
    <li>
      <Link
        ref={anchor}
        to={stockQuotePath(id, date)}
        replace
        state={linkState}
        aria-current={id === code ? 'page' : undefined}
        onClick={(event) => {
          if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          list.choose(id);
        }}
      >
        {label && <span>{label}</span>}
        <span className="stock-row-details">
          <small>{id}</small>
          {meta && <span> · {meta}</span>}
        </span>
      </Link>
      {truncated && (
        <Popover
          trigger="click"
          open={open}
          onOpenChange={setOpen}
          content={<div className="stock-row-full">{[label, id, meta].filter(Boolean).join(' · ')}</div>}
        >
          <button
            ref={info}
            type="button"
            aria-label={'完整信息 ' + id}
            aria-expanded={open}
            className="stock-row-info"
          >
            <InfoCircleOutlined />
          </button>
        </Popover>
      )}
      {!batch && (
        <Button
          type="text"
          className="stock-row-star"
          aria-label={star.label + ' ' + (label || id)}
          aria-pressed={watchlist.known ? star.saved : undefined}
          title={star.label}
          disabled={star.disabled}
          loading={star.busy}
          icon={star.saved ? <StarFilled /> : <StarOutlined />}
          onClick={() => watchlist.toggle(stock)}
        />
      )}
    </li>
  );
}

export function StockList(props: ListProps) {
  const { list, filters, batch } = props;
  const { view, search, watchlist } = filters;
  const { securities, searching, items, measure } = list;
  const scroll = useRef<HTMLDivElement>(null);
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

  const watchFailure = !batch && view === 'watchlist' && watchlist.error;
  return (
    <>
      {batch ? (
        <div className="stock-list-controls">
          <strong>选股结果 · {batch.length} 只</strong>
        </div>
      ) : (
        <>
          <StockControls filters={filters} />
          <WatchPool filters={filters} />
        </>
      )}
      {!batch && view === 'watchlist' && watchlist.account && !!watchlist.items.length && (
        <RefreshNotice query={watchlist.account} />
      )}
      {watchFailure && (
        <Alert
          type="error"
          title="自选加载失败"
          action={
            <Button
              aria-label="重试"
              loading={watchlist.fetching}
              onClick={() => watchlist.refresh({ cancelRefetch: false })}
            >
              重试
            </Button>
          }
        />
      )}
      <div className="stock-sidebar-scroll" ref={scroll}>
        {batch && !batch.length ? (
          <Empty description="选股结果已失效，请返回公式选股重新执行。" />
        ) : watchFailure ? null : searching ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : !batch && view === 'market' && securities.isError && !items.length ? (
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
              <StockRow {...props} key={stock.stock_code} stock={stock} />
            ))}
          </ul>
        ) : (
          <div className="stock-empty">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyLabel(filters)} />
            {search.trim() ? (
              <Button size="small" onClick={() => filters.setSearch('')}>
                清空搜索
              </Button>
            ) : (
              view === 'market' && (
                <Button size="small" aria-label="重试" onClick={() => list.pager.go(1)}>
                  重试
                </Button>
              )
            )}
          </div>
        )}
      </div>
      <StockPager
        key={[view, filters.exchange, search, list.pager.page, list.pager.pages].join(':')}
        {...list.pager}
      />
    </>
  );
}
