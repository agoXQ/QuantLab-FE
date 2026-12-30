import { App } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useTokenStore } from '@/store/auth';
import { researchApi, type WatchStock } from '@/api/research';

export type { WatchStock };

interface WatchlistStore {
  lists: Record<string, WatchStock[]>;
  imported: Record<string, string[]>;
  addGuest: (stocks: WatchStock[]) => number;
  removeGuest: (code: string) => void;
  markImported: (scope: string, stocks: WatchStock[]) => void;
}

const emptyList: WatchStock[] = [];
const emptyCodes: string[] = [];
export const guestWatchlistScope = 'guest';

function uniqueStocks(stocks: WatchStock[]) {
  const unique = new Map<string, WatchStock>();
  for (const stock of stocks) {
    const code = stock.stock_code.trim().toUpperCase().split('.')[0];
    if (/^\d{6}$/.test(code) && !unique.has(code)) {
      const { stock_name, exchange, industry, added_at } = stock;
      unique.set(code, { stock_code: code, stock_name, exchange, industry, added_at });
    }
  }
  return [...unique.values()];
}

export const useWatchlistStore = create<WatchlistStore>()(persist(
  (set, get) => ({
    lists: {},
    imported: {},
    addGuest: (stocks) => {
      const previous = get().lists[guestWatchlistScope] ?? emptyList;
      const known = new Set(previous.map((item) => item.stock_code.split('.')[0]));
      const now = new Date().toISOString();
      const additions = uniqueStocks(stocks).filter((stock) => !known.has(stock.stock_code))
        .map((stock) => ({ ...stock, added_at: now }));
      if (additions.length) {
        set((state) => ({ lists: { ...state.lists, [guestWatchlistScope]: [...previous, ...additions] } }));
      }
      return additions.length;
    },
    removeGuest: (code) => set((state) => ({
      lists: { ...state.lists, [guestWatchlistScope]: (state.lists[guestWatchlistScope] ?? emptyList)
        .filter((stock) => stock.stock_code.split('.')[0] !== code.split('.')[0]) },
    })),
    markImported: (scope, stocks) => set((state) => ({
      imported: { ...state.imported, [scope]: [...new Set([...(state.imported[scope] ?? []), ...stocks.map((stock) => stock.stock_code)])] },
    })),
  }),
  { name: 'quantlab-watchlists', partialize: ({ lists, imported }) => ({ lists, imported }) },
));

export function useWatchlist(date?: string) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const userId = useTokenStore((state) => state.isAuthenticated ? state.userId : null);
  const scope = userId ? `user:${userId}` : guestWatchlistScope;
  const guest = useWatchlistStore((state) => state.lists[guestWatchlistScope] ?? emptyList);
  const previousAccount = useWatchlistStore((state) => state.lists[scope] ?? emptyList);
  const imported = useWatchlistStore((state) => state.imported[scope] ?? emptyCodes);
  const addGuest = useWatchlistStore((state) => state.addGuest);
  const removeGuest = useWatchlistStore((state) => state.removeGuest);
  const markImported = useWatchlistStore((state) => state.markImported);
  const account = useQuery({
    queryKey: ['account-watchlist', userId, date],
    queryFn: () => researchApi.watchlist(date),
    enabled: !!userId,
    retry: false,
    staleTime: 30_000,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['account-watchlist', userId] });
  const addMutation = useMutation({
    mutationFn: async ({ stocks, importLocal }: { stocks: WatchStock[]; importLocal: boolean }) => {
      const items = uniqueStocks(stocks);
      if (!userId) {
        const added = addGuest(items);
        return { added, unchanged: items.length - added };
      }
      let added = 0;
      let unchanged = 0;
      for (let start = 0; start < items.length; start += 1000) {
        const result = await researchApi.addWatchStocks(items.slice(start, start + 1000), importLocal);
        added += result.added;
        unchanged += result.unchanged;
      }
      return { added, unchanged };
    },
    onSettled: () => { if (userId) void refresh(); },
  });
  const removeMutation = useMutation({
    mutationFn: async (code: string) => {
      if (userId) await researchApi.removeWatchStock(code);
      else removeGuest(code);
    },
    onSuccess: () => { if (userId) void refresh(); },
  });
  const known = new Set(account.data?.items.map((row) => row.stock_code));
  const imports = userId && account.data
    ? uniqueStocks([...previousAccount, ...guest]).filter((row) => !imported.includes(row.stock_code) && !known.has(row.stock_code))
    : [];
  const reportError = (error: unknown) => message.error(error instanceof Error ? error.message : '自选操作失败，请重试');
  return {
    items: userId ? account.data?.items ?? emptyList : guest,
    positions: userId ? account.data?.items : undefined,
    date: account.data?.date,
    signedIn: !!userId,
    account: userId ? account : undefined,
    loading: !!userId && (account.isPending || (!account.data?.items.length && account.fetchStatus !== 'idle')),
    error: !!userId && account.isError && !account.data?.items.length,
    refresh: account.refetch,
    pending: addMutation.isPending || removeMutation.isPending,
    importCount: imports.length,
    importBrowser: async () => {
      const result = await addMutation.mutateAsync({ stocks: imports, importLocal: true });
      markImported(scope, imports);
      return result;
    },
    add: (stock: WatchStock) => addMutation.mutate({ stocks: [stock], importLocal: false }, { onError: reportError }),
    addMany: (stocks: WatchStock[]) => addMutation.mutateAsync({ stocks, importLocal: false }),
    remove: (code: string) => removeMutation.mutate(code, { onError: reportError }),
    removeAsync: (code: string) => removeMutation.mutateAsync(code),
  };
}
