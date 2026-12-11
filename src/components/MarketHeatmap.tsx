import { useEffect, useMemo, useRef, useState } from 'react';
import { Empty, Segmented } from 'antd';
import { Link } from 'react-router-dom';
import type { Quote } from '@/api/marketDashboard';

type Item = Pick<Quote, 'code' | 'name' | 'amount' | 'pct_chg' | 'net_amount'>;
type Rect = { x: number; y: number; width: number; height: number };
type Weighted = { item: Item; area: number };
type Cell = Rect & Weighted;
type Metric = 'change' | 'flow';

const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 2 });
const formatValue = (value: number | null | undefined, kind: Metric) => value == null
  ? '无数据' : (value > 0 ? '+' : '') + (kind === 'change' ? value.toFixed(2) + '%' : compact.format(value) + '元');

function aspect(row: Weighted[], edge: number) {
  const total = row.reduce((sum, entry) => sum + entry.area, 0);
  const edgeSquared = edge * edge;
  return Math.max(edgeSquared * row[0].area / (total * total), total * total / (edgeSquared * row[row.length - 1].area));
}

function treemap(items: Item[], width: number, height: number): Cell[] {
  if (!items.length || width <= 0 || height <= 0) return [];
  const total = items.reduce((sum, item) => sum + item.amount!, 0);
  const weighted = items.map(item => ({ item, area: item.amount! / total * width * height }));
  const remaining = { x: 0, y: 0, width, height };
  const cells: Cell[] = [];
  let row: Weighted[] = [];
  const placeRow = () => {
    const vertical = remaining.width >= remaining.height;
    const edge = vertical ? remaining.height : remaining.width;
    const thickness = row.reduce((sum, entry) => sum + entry.area, 0) / edge;
    let offset = 0;
    for (const entry of row) {
      const length = entry.area / thickness;
      cells.push({
        ...entry,
        x: remaining.x + (vertical ? 0 : offset), y: remaining.y + (vertical ? offset : 0),
        width: vertical ? thickness : length, height: vertical ? length : thickness,
      });
      offset += length;
    }
    if (vertical) {
      remaining.x += thickness;
      remaining.width -= thickness;
    } else {
      remaining.y += thickness;
      remaining.height -= thickness;
    }
    row = [];
  };
  for (const entry of weighted) {
    if (row.length) {
      const edge = Math.min(remaining.width, remaining.height);
      if (aspect([...row, entry], edge) > aspect(row, edge)) placeRow();
    }
    row.push(entry);
  }
  if (row.length) placeRow();
  return cells;
}

function tileColor(value: number | null | undefined, scale: number) {
  if (value == null || value === 0) return '#26374d';
  const intensity = Math.min(1, Math.abs(value) / scale);
  return value > 0
    ? `hsl(350 58% ${22 + 14 * intensity}%)`
    : `hsl(158 60% ${17 + 11 * intensity}%)`;
}

export default function MarketHeatmap({ items, label, link, state, limit = 36 }: {
  items: Item[];
  label: string;
  link: (item: Item) => string;
  state?: { stockQuoteReturn: string };
  limit?: number;
}) {
  const [metric, setMetric] = useState<Metric>('change');
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const eligible = useMemo(() => items.filter(item => item.amount != null && Number.isFinite(item.amount) && item.amount > 0)
    .sort((a, b) => b.amount! - a.amount! || a.code.localeCompare(b.code)), [items]);
  const tileLimit = size.width > 0 && size.width < 530 ? Math.min(limit, 24) : limit;
  const top = useMemo(() => eligible.slice(0, tileLimit), [eligible, tileLimit]);
  const hasFlow = top.some(item => item.net_amount != null);
  const activeMetric = hasFlow ? metric : 'change';
  const cells = useMemo(() => treemap(top, size.width, size.height), [top, size]);
  const amounts = top.flatMap(item => item.net_amount == null ? [] : [Math.abs(item.net_amount)]).sort((a, b) => a - b);
  const colorScale = activeMetric === 'change' ? 5 : Math.max(1, amounts[Math.floor(amounts.length * 0.75)] ?? 1);
  const hasTiles = top.length > 0;
  useEffect(() => {
    const node = plot.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasTiles]);

  if (!top.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该交易日暂无可绘制的成交额数据" />;
  const valueFor = (item: Item) => activeMetric === 'change' ? item.pct_chg : item.net_amount;
  return <div className="market-heatmap">
    <div className="market-heatmap-toolbar">
      <Segmented aria-label="热力图着色" options={[
        { label: '涨跌幅', value: 'change' },
        { label: '主力净额', value: 'flow', disabled: !hasFlow },
      ]} value={activeMetric} onChange={(value) => setMetric(value as Metric)} />
      <span className="market-muted">面积表示成交额 · 成交额前 {top.length} / {items.length} 项</span>
    </div>
    <div ref={plot} className="market-heatmap-plot" role="group" aria-label={label}>
      {cells.map(({ item, x, y, width, height }) => {
        const value = valueFor(item);
        const change = formatValue(value, activeMetric);
        const description = `${item.name} · ${item.code} · ${activeMetric === 'change' ? '涨跌幅' : '主力净额'} ${change} · 成交额 ${compact.format(item.amount!)}元`;
        return <Link key={item.code} className="market-heatmap-tile" to={link(item)} state={state}
          aria-label={description} title={description}
          style={{ left: x, top: y, width, height, backgroundColor: tileColor(value, colorScale) }}>
          {width >= 39 && height >= 22 && <strong>{item.name}</strong>}
          {width >= 49 && height >= 43 && <span>{change}</span>}
        </Link>;
      })}
    </div>
    <div className="market-heatmap-key">
      <span><i className="negative" />{activeMetric === 'change' ? '下跌' : '净流出'}</span>
      <span><i className="neutral" />零值 / 无数据</span>
      <span><i className="positive" />{activeMetric === 'change' ? '上涨' : '净流入'}</span>
    </div>
  </div>;
}
