import { startTransition, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { marketApi } from '@/api/market';
import type { WatchStock } from '@/store/watchlist';
import { resizePage, stockSlice } from '@/utils/stocks';

type Step = -1 | 0 | 1;

type Page = {
  scope: string;
  code: string;
  position: number;
  total: number;
  page: number;
  size: number;
  items: WatchStock[];
};

type Command = { step: Step } | { page: number };

interface SidebarOptions {
  scope: string;
  code: string;
  keyword: string;
  ready: boolean;
  local?: WatchStock[];
  select: (target: string) => void;
}

// A manual page is a viewport only. Every public move is resolved again by
// code in a fresh server snapshot, independently of the last browsed page.
export function useSidebar({ scope, code, keyword, ready, local, select }: SidebarOptions) {
  const [size, setSize] = useState(0);
  const measured = useRef(0);
  const measure = useCallback((rows: number) => {
    measured.current = rows;
    setSize(rows);
  }, []);
  const [result, setResult] = useState<Page>();
  const current = result?.scope === scope && result.code === code ? result : undefined;
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Command>();
  const [browse, setBrowse] = useState<{ scope: string; code: string; page: number; size: number }>();
  const browsing = browse?.scope === scope && browse.code === code ? browse : undefined;

  // Switching back to a previous scope must revalidate its membership.
  useLayoutEffect(() => {
    setResult(undefined);
    setBrowse(undefined);
  }, [scope]);

  useLayoutEffect(() => {
    setFailure(undefined);
    setBusy(false);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [scope, code]);

  const request = useCallback(
    async (cmd: Command) => {
      if (active.current || !ready || local) return;
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setFailure(undefined);
      const { signal } = controller;
      try {
        // No transport is started for a discarded mount or filter.
        await Promise.resolve();
        signal.throwIfAborted();
        let capacity = measured.current;
        const params = { keyword: keyword || undefined, page_size: capacity || 1 };
        let next: Page;
        if ('page' in cmd) {
          if (!current || !capacity) throw new Error('未能确定浏览页');
          let data = await marketApi.securitiesPage({ ...params, page: cmd.page }, signal);
          const last = Math.ceil(data.total / capacity) || 1;
          if (data.page > last) data = await marketApi.securitiesPage({ ...params, page: last }, signal);
          let position = current.position;
          if (data.total !== current.total) {
            // A changed count invalidates membership even when the selected row
            // is outside this manually requested page. Keep the viewport intact.
            signal.throwIfAborted();
            const located = await marketApi.locateSecurity({ ...params, anchor_code: code, step: 0 }, signal);
            position = located.total === data.total ? located.location.position : 0;
          }
          next = { ...current, ...data, position, size: capacity };
        } else {
          const locate = (anchor_code: string, step: Step) =>
            marketApi.locateSecurity({ ...params, anchor_code, step, page_size: capacity || 1 }, signal);
          let data = await locate(code, cmd.step);
          const target =
            data.location.status === 'found'
              ? data.items[(data.location.position - 1) % data.page_size].stock_code
              : code;
          // Capacity can change while resolving a step. Never apply that step twice.
          while (!signal.aborted && measured.current !== capacity) {
            capacity = measured.current;
            data = await locate(target, 0);
            if (target !== code && data.location.status === 'missing') throw new Error('目标已移出名单');
          }
          next = { scope, code: target, ...data, size: capacity, position: data.location.position };
        }
        if (signal.aborted) return;
        startTransition(() => {
          setResult(next);
          if (next.code !== code) select(next.code);
          setBusy(false);
        });
      } catch {
        if (!signal.aborted) {
          setFailure(cmd);
          setBusy(false);
        }
      } finally {
        if (active.current === controller) active.current = null;
      }
    },
    [scope, code, ready, local, keyword, current, select],
  );

  useLayoutEffect(() => {
    if (!ready || busy || failure || local) return;
    if (!current || (size && !current.size)) void request({ step: 0 });
    else if (size && size !== current.size)
      void request({ page: resizePage(current.page, current.size, size) });
  }, [size, current, request, ready, busy, failure, local]);

  const position = !ready
    ? 0
    : local
      ? local.findIndex((stock) => stock.stock_code === code) + 1
      : (current?.position ?? 0);
  const localPage = browsing
    ? resizePage(browsing.page, browsing.size, size || 1)
    : Math.ceil(position / (size || 1)) || 1;
  const visible = local ? stockSlice(local, localPage, size || 1) : current;
  const total = ready ? (visible?.total ?? 0) : 0;
  const page = visible?.page ?? 1;
  const items = ready && size && (local || current?.size) ? (visible?.items ?? []) : [];
  // Remember the first visible local row across capacity changes. A new
  // selection starts on the selected stock's page, not the old viewport.
  useLayoutEffect(() => {
    if (local && ready && size && (browsing?.page !== page || browsing.size !== size)) {
      setBrowse({ scope, code, page, size });
    }
  }, [local, ready, size, browsing, page, scope, code]);
  const retry = failure && !busy ? () => void request(failure) : undefined;
  function go(page: number) {
    if (local) setBrowse({ scope, code, page, size });
    else void request({ page });
  }
  function choose(target: string) {
    if (busy || active.current || !ready) return;
    const row = items.findIndex((stock) => stock.stock_code === target);
    if (row < 0) return;
    startTransition(() => {
      if (current) setResult({ ...current, code: target, position: (page - 1) * current.size + row + 1 });
      setBrowse(undefined);
      setFailure(undefined);
      select(target);
    });
  }
  function move(step: -1 | 1) {
    if (!position || busy || position + step < 1 || position + step > total) return;
    if (local) {
      setBrowse(undefined);
      select(local[position + step - 1].stock_code);
    } else void request({ step });
  }
  const canMove = !busy && position > 0;
  return {
    position,
    total,
    items,
    measure,
    choose,
    retry,
    previous: canMove && position > 1 ? () => move(-1) : undefined,
    next: canMove && position < total ? () => move(1) : undefined,
    missing: ready && !position && !!(local || current) && !busy,
    searching: !ready || !size || (!local && !current?.size && !failure),
    securities: { isError: !!failure, refetch: retry },
    pager: {
      page,
      pages: size ? Math.ceil(total / size) : 0,
      go,
      busy,
      retry: failure && 'page' in failure ? retry : undefined,
    },
  };
}
