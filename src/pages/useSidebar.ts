import { startTransition, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { marketApi, type StockExchange } from '@/api/market';
import type { WatchStock } from '@/store/watchlist';
import { resizePage, stockSlice } from '@/utils/stocks';

type Step = -1 | 0 | 1;
type Command = { step: Step } | { page: number; size: number };
type Rows = Awaited<ReturnType<typeof marketApi.securitiesPage>>;
type Page = Pick<Rows, 'page' | 'total'> & {
  scope: string;
  code: string;
  position: number;
  size: number;
  items: WatchStock[];
};

interface SidebarOptions {
  scope: string;
  code: string;
  keyword: string;
  exchange?: StockExchange;
  filterRevision?: number;
  ready: boolean;
  local?: WatchStock[];
  select: (target: string) => void;
}

// Combining a positioned stock with a different visible page is only safe
// when the count and the stock's presence (or absence) agree on both reads.
function checkPosition(rows: Rows, code: string, total: number, position: number) {
  const offset = (rows.page - 1) * rows.page_size;
  if (
    rows.total !== total ||
    rows.items.some((item, i) => (item.stock_code === code) !== (offset + i + 1 === position))
  ) {
    throw new Error('股票名单已发生变化，请重试');
  }
}

type Filter = Pick<SidebarOptions, 'exchange' | 'keyword' | 'code'>;

// The anchor and the visible page are independent. A resize can interrupt
// either read. Re-locate the already selected target instead of stepping twice.
async function readPage(
  { code, keyword, exchange }: Filter,
  cmd: Command,
  current: Page | undefined,
  firstPage: boolean,
  measured: { current: number },
  signal: AbortSignal,
) {
  let target = code;
  let step = 'step' in cmd ? cmd.step : 0;
  for (;;) {
    signal.throwIfAborted();
    const size = measured.current;
    const params = { exchange, keyword, page_size: size || 1 };
    let rows: Rows;
    let position: number;
    if ('page' in cmd) {
      if (!current || !size) throw new Error('未能确定浏览页');
      const page = resizePage(cmd.page, cmd.size, size);
      rows = await marketApi.securitiesPage({ ...params, page }, signal);
      const last = Math.ceil(rows.total / size) || 1;
      if (page > last) {
        signal.throwIfAborted();
        rows = await marketApi.securitiesPage({ ...params, page: last }, signal);
        if (last > (Math.ceil(rows.total / size) || 1)) throw new Error('股票名单已发生变化，请重试');
      }
      let anchor = current;
      if (rows.total !== current.total) {
        signal.throwIfAborted();
        const located = await marketApi.locateSecurity({ ...params, anchor_code: code, step: 0 }, signal);
        anchor = { ...current, position: located.location.position, total: located.total };
      }
      position = anchor.position;
      checkPosition(rows, code, anchor.total, position);
    } else {
      const located = await marketApi.locateSecurity({ ...params, anchor_code: target, step }, signal);
      if (target !== code && located.location.status === 'missing') throw new Error('目标已移出名单');
      position = located.location.position;
      if (located.location.status === 'found') {
        target = located.items[(position - 1) % located.page_size].stock_code;
      }
      step = 0;
      rows = located;
      if (!cmd.step && firstPage && size && located.page > 1) {
        signal.throwIfAborted();
        rows = await marketApi.securitiesPage({ ...params, page: 1 }, signal);
        checkPosition(rows, code, located.total, position);
      }
    }
    if (size === measured.current) {
      return { code: target, position, page: rows.page, total: rows.total, items: rows.items, size };
    }
  }
}

export function useSidebar({
  scope,
  code,
  keyword,
  exchange,
  filterRevision = 0,
  ready,
  local,
  select,
}: SidebarOptions) {
  const [size, setSize] = useState(0);
  const measured = useRef(0);
  const measure = useCallback((rows: number) => {
    if (rows < 1) return;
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
  const [selectedRevision, setSelectedRevision] = useState(0);
  const firstPage = selectedRevision !== filterRevision;
  const attempt = useMemo(
    () => ({ scope, code, exchange, keyword, filterRevision, ready }),
    [scope, code, exchange, keyword, filterRevision, ready],
  );
  const latest = useRef<typeof attempt | null>(null);

  // A -> B -> A must not reuse the first A's in-flight selection or retry.
  useLayoutEffect(() => {
    setResult(undefined);
    setBrowse(undefined);
  }, [scope, filterRevision]);

  useLayoutEffect(() => {
    latest.current = attempt;
    setFailure(undefined);
    setBusy(false);
    return () => {
      latest.current = null;
      active.current?.abort();
      active.current = null;
    };
  }, [attempt]);

  const request = useCallback(
    async (cmd: Command) => {
      if (active.current || !ready || local || latest.current !== attempt) return;
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setFailure(undefined);
      const { signal } = controller;
      try {
        // No transport is started for a discarded mount or filter.
        await Promise.resolve();
        const next = await readPage(attempt, cmd, current, firstPage, measured, signal);
        if (signal.aborted || latest.current !== attempt) return;
        startTransition(() => {
          setResult({ ...next, scope });
          if (next.code !== code) {
            setSelectedRevision(filterRevision);
            select(next.code);
          }
          setBusy(false);
        });
      } catch {
        if (!signal.aborted && latest.current === attempt) {
          setFailure(cmd);
          setBusy(false);
        }
      } finally {
        if (active.current === controller) active.current = null;
      }
    },
    [scope, code, ready, local, attempt, current, firstPage, filterRevision, select],
  );

  useLayoutEffect(() => {
    if (!ready || busy || failure || local) return;
    if (!current || (size && !current.size)) void request({ step: 0 });
    else if (size && size !== current.size) void request({ page: current.page, size: current.size });
  }, [size, current, request, ready, busy, failure, local]);

  const position = !ready
    ? 0
    : local
      ? local.findIndex((stock) => stock.stock_code === code) + 1
      : (current?.position ?? 0);
  const localPage = browsing
    ? resizePage(browsing.page, browsing.size, size || 1)
    : firstPage
      ? 1
      : Math.ceil(position / (size || 1)) || 1;
  const visible = local ? stockSlice(local, localPage, size || 1) : current;
  const total = ready ? (visible?.total ?? 0) : 0;
  const page = visible?.page ?? 1;
  const items = ready && size && (local || current?.size) ? (visible?.items ?? []) : [];
  useLayoutEffect(() => {
    if (local && ready && size && (browsing?.page !== page || browsing.size !== size)) {
      setBrowse({ scope, code, page, size });
    }
  }, [local, ready, size, browsing, page, scope, code]);

  const retry = failure && !busy ? () => void request(failure) : undefined;
  function go(page: number) {
    if (local) setBrowse({ scope, code, page, size });
    else void request({ page, size });
  }
  function choose(target: string) {
    if (busy || active.current || !ready || latest.current !== attempt) return;
    const row = items.findIndex((stock) => stock.stock_code === target);
    if (row < 0) return;
    startTransition(() => {
      if (current) setResult({ ...current, code: target, position: (page - 1) * current.size + row + 1 });
      setSelectedRevision(filterRevision);
      setBrowse(undefined);
      setFailure(undefined);
      select(target);
    });
  }
  function move(step: -1 | 1) {
    if (!position || busy || failure || position + step < 1 || position + step > total) return;
    if (local) {
      setSelectedRevision(filterRevision);
      setBrowse(undefined);
      select(local[position + step - 1].stock_code);
    } else void request({ step });
  }
  const canMove = !busy && !failure && position > 0;
  return {
    position,
    total,
    items,
    measure,
    choose,
    retry: failure && 'step' in failure ? retry : undefined,
    previous: canMove && position > 1 ? () => move(-1) : undefined,
    next: canMove && position < total ? () => move(1) : undefined,
    missing: ready && total > 0 && !position && !busy && !failure,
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
