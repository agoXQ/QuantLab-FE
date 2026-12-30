export type QueryStatus = {
  isPending: boolean;
  isError: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
};

// For enabled queries only. Cached empty results are inconclusive during refetch.
export function queryDisplay(query: QueryStatus, hasContent: boolean) {
  if (query.fetchStatus === 'paused') return hasContent ? 'paused-refresh' : 'paused';
  if (query.isPending || query.fetchStatus === 'fetching') return hasContent ? 'refreshing' : 'loading';
  if (query.isError) return hasContent ? 'stale' : 'failed';
  return 'ready';
}
