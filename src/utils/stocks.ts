export const exchangeNames: Record<string, string> = { SSE: '上交所', SZSE: '深交所', BSE: '北交所' };

export function parseStockCodes(raw: string) {
  return [...new Set(raw.trim().toUpperCase().split(/[\s,，;；]+/).filter(Boolean))];
}

export function stockQuotePath(code: string, tradeDate?: string) {
  const path = `/markets/${encodeURIComponent(code)}`;
  return tradeDate ? `${path}?${new URLSearchParams({ date: tradeDate })}` : path;
}
