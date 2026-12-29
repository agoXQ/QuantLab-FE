export interface StockNavigation {
  label: string;
  position: number;
  total: number;
  note?: string;
  retry?: () => void;
  previous?: () => void;
  next?: () => void;
  back: React.ReactNode;
  list: React.ReactNode;
}

export const exchangeNames: Record<string, string> = { SSE: '上交所', SZSE: '深交所', BSE: '北交所' };

export function parseStockCodes(raw: string) {
  return [
    ...new Set(
      raw
        .trim()
        .toUpperCase()
        .split(/[\s,，;；]+/)
        .filter(Boolean),
    ),
  ];
}

export function stockQuotePath(code: string, tradeDate?: string) {
  const path = `/markets/${encodeURIComponent(code)}`;
  return tradeDate ? `${path}?${new URLSearchParams({ date: tradeDate })}` : path;
}

export function stockListOrigin(source: string): { view: 'market' | 'watchlist'; search: string } {
  const [path, query] = source.split('?');
  const params = new URLSearchParams(query);
  const directory = path === '/markets/stocks';
  const watch = path === '/markets/watchlist' || (directory && params.get('view') === 'watchlist');
  return { view: watch ? 'watchlist' : 'market', search: directory ? (params.get('q') ?? '') : '' };
}

export function uniqueSecurities<T extends { stock_code: string }>(pages: { items: T[] }[]) {
  const byCode = new Map<string, T>();
  for (const page of pages) {
    for (const item of page.items) byCode.set(item.stock_code, item);
  }
  return [...byCode.values()];
}

export function stockRowCapacity(height: number) {
  return Math.min(500, Math.max(1, Math.floor(height / 46)));
}

export function resizePage(page: number, oldSize: number, size: number) {
  return Math.floor(((page - 1) * oldSize) / size) + 1;
}

export function pageNumber(value: string, pages: number) {
  const n = Number(value);
  return /^\d+$/.test(value) && n >= 1 && n <= pages ? n : null;
}

export function pageNumbers(page: number, pages: number) {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1);
  const middle = Math.max(3, Math.min(page, pages - 2));
  return [1, middle - 1, middle, middle + 1, pages];
}

export function stockSlice<T>(all: T[], requested: number, size: number) {
  const page = Math.min(requested, Math.ceil(all.length / size) || 1);
  return { page, items: all.slice((page - 1) * size, page * size), total: all.length };
}
