export const exchangeNames: Record<string, string> = { SSE: '上交所', SZSE: '深交所', BSE: '北交所' };

export function parseStockCodes(raw: string) {
  return [...new Set(raw.trim().toUpperCase().split(/[\s,，;；]+/).filter(Boolean))];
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
  return { view: watch ? 'watchlist' : 'market', search: directory ? params.get('q') ?? '' : '' };
}

export function uniqueSecurities<T extends { stock_code: string }>(pages: { items: T[] }[]) {
  const byCode = new Map<string, T>();
  for (const page of pages) {
    for (const item of page.items) byCode.set(item.stock_code, item);
  }
  return [...byCode.values()];
}

export function stockRowCapacity(height: number) {
  return Math.max(1, Math.floor(height / 46));
}
