/* global window, document */
import { createElement, useState, useLayoutEffect, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { useSidebar } from '../src/pages/useSidebar.ts';

// Mount the production hook in isolation so page sizing, account changes and
// out-of-order replies can be controlled without involving quotes/charts.
function Fixture() {
  const [options, update] = useState(window.initialList);
  const list = useSidebar({
    ...options,
    select: (code) => update((old) => ({ ...old, code })),
  });
  useLayoutEffect(() => {
    window.list = list;
    window.update = (next) => update((old) => ({ ...old, ...next }));
    window.snapshot = {
      code: options.code,
      page: list.pager.page,
      pages: list.pager.pages,
      position: list.position,
      total: list.total,
      matches: list.items.map((s) => s.stock_code),
      missing: list.missing,
      previous: !!list.previous,
      next: !!list.next,
      busy: list.pager.busy,
      loading: list.searching,
      failed: list.securities.isError,
      retryPage: !!list.pager.retry,
      retryMove: !!list.retry,
    };
  });
  useLayoutEffect(() => {
    if (options.size) list.measure(options.size);
  }, [list.measure, options.size]);
  return null;
}
createRoot(document.getElementById('root')).render(createElement(StrictMode, null, createElement(Fixture)));
