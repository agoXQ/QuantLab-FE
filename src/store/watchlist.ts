import { App } from 'antd';
import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiError } from '@/api/client';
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

// Even a quick switch back to the same user needs a new read. An aborted
// request may already have been applied on the server.
type StarOperation = { busy: boolean; target: boolean };
const useWatchSession = create<{
  controller: AbortController;
  revision: number;
  operations: Record<string, StarOperation>;
}>(() => ({ controller: new AbortController(), revision: 0, operations: {} }));

useTokenStore.subscribe((next, previous) => {
  if (next.userId === previous.userId && next.isAuthenticated === previous.isAuthenticated) return;
  const session = useWatchSession.getState();
  session.controller.abort();
  useWatchSession.setState({
    controller: new AbortController(),
    revision: session.revision + 1,
    operations: {},
  });
});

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

export const useWatchlistStore = create<WatchlistStore>()(
  persist(
    (set, get) => {
      function saveGuest(next: WatchStock[]) {
        // Zustand updates memory before persisting. If storage refuses the
        // write, put the confirmed list back without touching import records.
        const lists = get().lists;
        try {
          set({ lists: { ...lists, [guestWatchlistScope]: next } });
        } catch (error) {
          try {
            set({ lists });
          } catch {
            /* storage can remain unavailable */
          }
          throw error;
        }
      }
      return {
        lists: {},
        imported: {},
        addGuest: (stocks) => {
          const previous = get().lists[guestWatchlistScope] ?? emptyList;
          const known = new Set(previous.map((item) => item.stock_code.split('.')[0]));
          const now = new Date().toISOString();
          const additions = uniqueStocks(stocks)
            .filter((stock) => !known.has(stock.stock_code))
            .map((stock) => ({ ...stock, added_at: now }));
          if (additions.length) {
            saveGuest([...previous, ...additions]);
          }
          return additions.length;
        },
        removeGuest: (code) =>
          saveGuest(
            (get().lists[guestWatchlistScope] ?? emptyList).filter(
              (stock) => stock.stock_code.split('.')[0] !== code.split('.')[0],
            ),
          ),
        markImported: (scope, stocks) =>
          set((state) => ({
            imported: {
              ...state.imported,
              [scope]: [
                ...new Set([...(state.imported[scope] ?? []), ...stocks.map((stock) => stock.stock_code)]),
              ],
            },
          })),
      };
    },
    { name: 'quantlab-watchlists', partialize: ({ lists, imported }) => ({ lists, imported }) },
  ),
);

const watchKey = (userId: number | null, date: string | undefined, horizon: number, revision: number) => [
  'account-watchlist',
  userId,
  date,
  { revision, horizon },
];

export function useAccountWatchlist(
  date: string | undefined,
  horizon: number,
  enabled: boolean,
  fresh = false,
) {
  const userId = useTokenStore((state) => (state.isAuthenticated ? state.userId : null));
  const revision = useWatchSession((state) => state.revision);
  const owner = useWatchSession((state) => state.controller.signal);
  return useQuery({
    queryKey: watchKey(userId, date, horizon, revision),
    queryFn: async ({ signal }) => {
      const active = AbortSignal.any([signal, owner]);
      active.throwIfAborted();
      const result = await researchApi.watchlist(date, horizon, active);
      active.throwIfAborted();
      if (
        !Array.isArray(result.items) ||
        result.items.some(
          (item) => typeof item?.stock_code !== 'string' || !/^\d{6}$/.test(item.stock_code.split('.')[0]),
        )
      )
        throw new Error('自选数据无效');
      return result;
    },
    enabled: enabled && !!userId,
    refetchOnMount: fresh ? 'always' : true,
    retry: false,
    staleTime: fresh ? 0 : 30_000,
  });
}

export function useWatchlist(date?: string, { fresh = false } = {}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const userId = useTokenStore((state) => (state.isAuthenticated ? state.userId : null));
  const authenticating = useTokenStore((state) => state.isAuthenticated && !state.userId);
  const { controller, revision, operations } = useWatchSession();
  const owner = controller.signal;
  const scope = userId ? `user:${userId}` : guestWatchlistScope;
  const guest = useWatchlistStore((state) => state.lists[guestWatchlistScope] ?? emptyList);
  const previousAccount = useWatchlistStore((state) => state.lists[scope] ?? emptyList);
  const imported = useWatchlistStore((state) => state.imported[scope] ?? emptyCodes);
  const addGuest = useWatchlistStore((state) => state.addGuest);
  const removeGuest = useWatchlistStore((state) => state.removeGuest);
  const markImported = useWatchlistStore((state) => state.markImported);
  const queryKey = watchKey(userId, date, 10, revision);
  const account = useAccountWatchlist(date, 10, true, fresh);
  const items = authenticating ? emptyList : userId ? (account.data?.items ?? emptyList) : guest;
  const known = !authenticating && (!userId || !!account.data);
  const members = new Set(items.map((item) => item.stock_code.split('.')[0]));
  const imports =
    userId && account.data
      ? uniqueStocks([...previousAccount, ...guest]).filter(
          (row) => !imported.includes(row.stock_code) && !members.has(row.stock_code),
        )
      : [];

  const addMutation = useMutation({
    mutationFn: async ({
      stocks,
      importLocal,
      signal,
    }: {
      stocks: WatchStock[];
      importLocal: boolean;
      signal: AbortSignal;
    }) => {
      signal.throwIfAborted();
      const normalized = uniqueStocks(stocks);
      if (!userId) {
        const added = addGuest(normalized);
        return { added, unchanged: normalized.length - added };
      }
      let added = 0;
      let unchanged = 0;
      for (let start = 0; start < normalized.length; start += 1000) {
        signal.throwIfAborted();
        const result = await researchApi.addWatchStocks(
          normalized.slice(start, start + 1000),
          importLocal,
          signal,
        );
        added += result.added;
        unchanged += result.unchanged;
      }
      return { added, unchanged };
    },
  });
  const removeMutation = useMutation({
    mutationFn: async ({ code, signal }: { code: string; signal: AbortSignal }) => {
      signal.throwIfAborted();
      if (userId) await researchApi.removeWatchStock(code, signal);
      else removeGuest(code);
    },
  });
  const addMany = (stocks: WatchStock[], importLocal = false) =>
    addMutation.mutateAsync({ stocks, importLocal, signal: owner });
  const removeAsync = (code: string) => removeMutation.mutateAsync({ code, signal: owner });
  const refresh = () => qc.invalidateQueries({ queryKey: ['account-watchlist', userId] });
  function refreshAfter<T>(request: Promise<T>) {
    return request.finally(() => {
      if (userId && !owner.aborted) void refresh();
    });
  }

  // Reads confirming two concurrent writes must not cancel each other. Each
  // confirmation starts after its write, never from a pre-write response.
  const reads = useRef(Promise.resolve());
  function confirm(code: string, target: boolean) {
    const read = reads.current.then(async () => {
      owner.throwIfAborted();
      await refresh();
      owner.throwIfAborted();
      const snapshot = qc.getQueryState<Awaited<ReturnType<typeof researchApi.watchlist>>>(queryKey);
      if (!snapshot?.data || snapshot.status !== 'success' || snapshot.isInvalidated) {
        throw new Error('自选刷新失败');
      }
      return snapshot.data.items.some((item) => item.stock_code.split('.')[0] === code) === target;
    });
    reads.current = read.then(
      () => {},
      () => {},
    );
    return read;
  }

  function star(code: string) {
    const key = code.split('.')[0];
    const saved = members.has(key);
    const task = operations[key];
    const busy = !!task?.busy || (!known && (account.isFetching || !account.isError));
    const failed = !!task && !task.busy && task.target !== saved;
    const label = !known
      ? busy
        ? '正在加载自选'
        : '重试加载自选'
      : (failed ? '重试' : '') + (saved ? '移出自选' : '加入自选');
    return { saved, busy, failed, disabled: busy || !/^\d{6}$/.test(key), label };
  }

  async function toggle(stock: WatchStock) {
    const code = stock.stock_code.split('.')[0];
    const current = star(code);
    // Both buttons can be pressed in one render. Read and acquire the lock
    // synchronously rather than relying on the mutation observer's next render.
    const previous = useWatchSession.getState().operations[code];
    if (owner.aborted || current.disabled || previous?.busy) return;
    if (!known) {
      await account.refetch();
      return;
    }
    const target = current.failed && previous ? previous.target : !current.saved;
    const update = (busy: boolean, done = false) => {
      if (owner.aborted) return;
      const next = { ...useWatchSession.getState().operations };
      if (done) delete next[code];
      else next[code] = { busy, target };
      useWatchSession.setState({ operations: next });
    };
    update(true);
    let done = false;
    try {
      // A previous response may have been lost after the service wrote the
      // membership. Confirm the original target before submitting it again.
      if (userId && previous?.target === target && (await confirm(code, target))) {
        done = true;
        return;
      }
      try {
        if (target) await addMany([stock]);
        else await removeAsync(code);
      } catch (error) {
        if (!userId || owner.aborted || (error instanceof ApiError && error.status > 0 && error.status < 500))
          throw error;
        // A transport error leaves the outcome unknown. Read back below.
      }
      done = !userId || (await confirm(code, target));
      if (!done) throw new Error('自选状态未更新');
    } catch {
      if (!owner.aborted) message.error(`${target ? '加入' : '移出'}自选未确认，请点击星标重试`);
    } finally {
      update(false, done);
    }
  }

  return {
    items,
    known,
    star,
    toggle,
    positions: userId ? account.data?.items : undefined,
    date: account.data?.date,
    signedIn: !!userId,
    account: userId ? account : undefined,
    loading:
      authenticating || (!!userId && (account.isPending || (!items.length && account.fetchStatus !== 'idle'))),
    fetching: account.isFetching,
    // An entry needs a successful new read before choosing the first stock.
    error: !!userId && account.isError && (fresh || !items.length),
    refresh: account.refetch,
    pending: addMutation.isPending || removeMutation.isPending,
    importCount: imports.length,
    importBrowser: async () => {
      const result = await refreshAfter(addMany(imports, true));
      owner.throwIfAborted();
      markImported(scope, imports);
      return result;
    },
    add: (stock: WatchStock) => {
      if (!star(stock.stock_code).saved) void toggle(stock);
    },
    addMany: (stocks: WatchStock[]) => refreshAfter(addMany(stocks)),
    remove: (code: string) => {
      const stock = items.find((item) => item.stock_code === code);
      if (stock) void toggle(stock);
    },
    removeAsync: (code: string) => refreshAfter(removeAsync(code)),
  };
}
