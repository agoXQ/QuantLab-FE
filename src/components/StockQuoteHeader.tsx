import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Drawer } from 'antd';
import { EllipsisOutlined, LeftOutlined, RightOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { useWatchlist, type WatchStock } from '@/store/watchlist';
import { exchangeNames, type StockNavigation } from '@/utils/stocks';
import PatternScreen from './PatternScreen';
import StockPrediction from './StockPrediction';
import RouteButton from './RouteButton';

type Props = {
  code: string;
  stock?: WatchStock;
  navigation?: StockNavigation;
  date?: string;
  lastDay?: string;
};

// Keep dialog state outside the drawer. Only the launchers change their placement.
export default function StockQuoteHeader({ code, stock, navigation: nav, date, lastDay }: Props) {
  const watch = useWatchlist();
  const saved = watch.items.some(item => item.stock_code === code);
  const name = stock?.stock_name || code;
  const heading = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState(false);
  const [direct, setDirect] = useState(0);
  useLayoutEffect(() => {
    const bar = heading.current!;
    const group = bar.querySelector<HTMLElement>('.stock-board-nav')!;
    const meter = bar.querySelector<HTMLElement>('.quote-measure')!;
    const reflow = () => {
      const [prediction, pattern, formula, overflow] = [...meter.children].map(el => el.getBoundingClientRect().width + 6);
      const space = bar.clientWidth - group.getBoundingClientRect().width - 8;
      const count = bar.clientWidth < 480 ? 0 : space >= prediction + pattern + formula ? 3 :
        space >= prediction + pattern + overflow ? 2 : space >= prediction + overflow ? 1 : 0;
      setDirect(count);
      if (count === 3) setMenu(false);
    };
    reflow();
    const observer = new ResizeObserver(reflow);
    for (const node of [bar, group, meter]) observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const slot = (priority: number, trigger: ReactNode) => direct >= priority ? trigger : sheet &&
    createPortal(<div onClick={() => setMenu(false)}>{trigger}</div>, sheet);
  const starLabel = saved ? '移出自选' : '加入自选';
  return <>
    <header className="stock-quote-heading" ref={heading}>
      <div className="stock-board-nav">
        {nav?.back}
        <div className="quote-identity">
          <h1 title={name}>{name}</h1>
          <span>{code}{stock?.exchange && ' · ' + (exchangeNames[stock.exchange] ?? stock.exchange)}</span>
        </div>
        {nav && <div className="quote-stepper">
          <button aria-label="上一只" aria-keyshortcuts="PageUp" title="上一只 (PageUp)" onClick={nav.previous} disabled={!nav.previous}><LeftOutlined /></button>
          <span title={nav.label} aria-label={nav.label + ' ' + nav.position + '/' + nav.total}>
            <small>{nav.label}</small>
            {nav.position || '—'} / {nav.total || '—'}
          </span>
          <button aria-label="下一只" aria-keyshortcuts="PageDown" title="下一只 (PageDown)" onClick={nav.next} disabled={!nav.next}><RightOutlined /></button>
        </div>}
        {nav?.list}
        <Button aria-label={starLabel} aria-pressed={saved} title={starLabel} className="quote-star"
          loading={watch.pending} disabled={!stock || watch.loading} icon={saved ? <StarFilled /> : <StarOutlined />}
          onClick={() => stock && (saved ? watch.remove(code) : watch.add(stock))}>
          <span className="quote-star-name">{starLabel}</span>
        </Button>
      </div>
      <div className="stock-quote-actions">
        {stock && <>
          {slot(3, <RouteButton to={'/formulas/screener?' + new URLSearchParams({ stocks: code, ...(lastDay ? { date: lastDay } : {}) })}>公式选股</RouteButton>)}
          <PatternScreen code={code} date={date} codes={watch.items.map(item => item.stock_code)}
            present={button => slot(2, button)} />
          <StockPrediction code={code} name={name} present={button => slot(1, button)} />
        </>}
        {direct < 3 && <Button ref={more} aria-label="更多" title="更多" disabled={!stock} aria-expanded={menu}
          icon={<EllipsisOutlined />} onClick={() => setMenu(true)} />}
      </div>
      <div className="quote-measure" aria-hidden="true">
        <i data-label="预测走势" /><i data-label="形态选股" /><i data-label="公式选股" /><i />
      </div>
    </header>
    {nav?.note && <p role="status" className="stock-quote-note">{nav.note}
      {nav.retry && <button onClick={nav.retry}>重试定位</button>}</p>}
    <Drawer placement="bottom" title="更多操作" size="auto" open={menu} onClose={() => setMenu(false)}
      styles={{ body: { padding: 0 }, section: { maxHeight: '85dvh' } }}
      afterOpenChange={visible => {
        if (!visible && document.activeElement === document.body) (more.current ?? heading.current?.querySelector<HTMLElement>('.quote-star'))?.focus();
      }}>
      <div className="quote-action-sheet" ref={setSheet} />
    </Drawer>
  </>;
}
