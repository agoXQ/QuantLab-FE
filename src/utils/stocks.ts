import type { StockExchange } from '@/api/market';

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

export type StockFilter = {
  view: 'market' | 'watchlist';
  search: string;
  exchange?: StockExchange;
};

export function isExchange(value: unknown): value is StockExchange {
  return value === 'SSE' || value === 'SZSE' || value === 'BSE';
}

export function stockListOrigin(source: string): StockFilter & { invalid?: true } {
  const path = source.split('?')[0];
  const params = new URLSearchParams(source.slice(path.length));
  const directory = path === '/markets/stocks';
  const search = directory ? (params.get('q') ?? '').trim() : '';
  if (path === '/markets/watchlist' || (directory && params.get('view') === 'watchlist'))
    return { view: 'watchlist', search };
  if (directory && params.has('exchange')) {
    const values = params.getAll('exchange');
    return values.length === 1 && isExchange(values[0])
      ? { view: 'market', search, exchange: values[0] }
      : { view: 'market', search, invalid: true };
  }
  return { view: 'market', search };
}

export function filterWatchlist<T extends { stock_code: string; stock_name: string }>(
  rows: T[],
  search: string,
) {
  const word = search.trim().toUpperCase();
  return word
    ? rows.filter((row) => row.stock_code.includes(word) || row.stock_name?.toUpperCase().includes(word))
    : rows;
}

// Preserve the original search string. The formula batch is keyed by that exact URL.
export function stockReturn(value: unknown, date?: string, directory = false): string {
  const fallback = date ? '/markets?date=' + date : '/markets';
  if (typeof value !== 'string' || /[\\#\p{Cc}]/u.test(value)) return fallback;
  const path = value.split('?')[0];
  if (path === '/formulas/screener' && !directory) return value;
  if (
    !/^\/markets(?:\/(?:watchlist|turnover|funds|(?:sectors|etfs)(?:\/(?:[\w.-]|%[\da-fA-F]{2})+)?))?$/.test(
      path,
    )
  )
    return fallback;
  const params = new URLSearchParams(value.slice(path.length));
  if (path === '/markets' && params.get('ranking') !== 'turnover' && (params.has('q') || params.has('view')))
    return fallback;
  try {
    const segment = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
    if (segment === '.' || segment === '..' || /[\\/\p{Cc}]/u.test(segment)) return fallback;
  } catch {
    return fallback;
  }
  return value;
}

export function marketOrigin(
  pathname: string,
  search: string,
  state: { sectorReturn?: unknown; etfIndex?: unknown } | null,
) {
  const extra: { sectorReturn?: string; etfIndex?: string } = {};
  if (
    pathname.startsWith('/markets/sectors/') &&
    typeof state?.sectorReturn === 'string' &&
    state.sectorReturn.split('?')[0] === '/markets/funds' &&
    stockReturn(state.sectorReturn) === state.sectorReturn
  )
    extra.sectorReturn = state.sectorReturn;
  if (
    pathname.startsWith('/markets/etfs/') &&
    typeof state?.etfIndex === 'string' &&
    state.etfIndex.trim() &&
    !/[\p{Cc}]/u.test(state.etfIndex)
  )
    extra.etfIndex = state.etfIndex;
  return { stockQuoteReturn: pathname + search, ...extra };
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
