import type { IChartApi, LogicalRange } from 'lightweight-charts';

function equalRange(a: LogicalRange, b: LogicalRange | null) {
  return b && Math.abs(a.from - b.from) < 1e-6 && Math.abs(a.to - b.to) < 1e-6;
}

// Each subscription lives for one generation of the series. Only an explicit
// gesture in the sub-chart can move the primary range (and trigger history).
export function syncTrainingCharts(main: IChartApi, sub: IChartApi, content: HTMLElement) {
  const root = main.chartElement();
  const primary = main.timeScale();
  const secondary = sub.timeScale();
  let frame = 0;
  let interacting = false;
  let endFrame = 0;
  let lastSent: LogicalRange | null = null;
  let requested: LogicalRange | null = null;
  let lastWidth = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(align);
  };
  const resize = new ResizeObserver(schedule);
  function align() {
    frame = 0;
    const primaryRow = main.panes()[0]?.getHTMLElement();
    const secondaryRow = sub.panes()[0]?.getHTMLElement();
    if (!primaryRow || !secondaryRow) return;
    const a = main.paneSize(0).width;
    const b = sub.paneSize(0).width;
    if (!a || !b) return;
    // Observe the drawing surfaces as well as the outer box. Changing a price
    // label can resize a plot without changing either chart's total width.
    for (const row of [primaryRow, secondaryRow]) {
      const surface = row.querySelector('canvas');
      if (surface) resize.observe(surface);
    }
    // A resize can reach the two ResizeObservers on different frames.
    // Never convert a transient window width difference into a price gutter.
    if (Math.abs(primaryRow.clientWidth - secondaryRow.clientWidth) > 1) return;
    if (a !== b) {
      const wider = a > b ? main : sub;
      const minimumWidth = wider.priceScale('right').width() + Math.abs(a - b);
      if (minimumWidth !== wider.options().rightPriceScale.minimumWidth) {
        wider.applyOptions({ rightPriceScale: { minimumWidth } });
      }
    }
    const range = primary.getVisibleLogicalRange();
    if (!range) return;
    if (lastWidth !== a) {
      lastWidth = a;
      interacting = false;
      requested = null;
    }
    if (requested) {
      const next = requested;
      requested = null;
      if (!equalRange(next, range)) {
        primary.setVisibleLogicalRange(next);
        schedule();
        return;
      }
    }
    const other = secondary.getVisibleLogicalRange();
    if (!equalRange(range, other)) {
      lastSent = range;
      secondary.setVisibleLogicalRange(range);
    }
  }
  const onSecondary = (range: LogicalRange | null) => {
    if (!range) return;
    if (interacting && !equalRange(range, lastSent)) requested = range;
    lastSent = null;
    schedule();
  };
  const reset = () => {
    cancelAnimationFrame(endFrame);
    interacting = false;
    requested = null;
  };
  const start = (event: PointerEvent | WheelEvent) => {
    cancelAnimationFrame(endFrame);
    interacting = event.target instanceof HTMLCanvasElement;
  };
  const finish = () => {
    if (!interacting) return;
    cancelAnimationFrame(endFrame);
    // Chart gestures may emit their last range on the following paint.
    endFrame = requestAnimationFrame(() => {
      endFrame = requestAnimationFrame(() => {
        interacting = false;
      });
    });
  };
  const wheel = (event: WheelEvent) => {
    if (content.parentElement?.classList.contains('tw-overflow')) {
      if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? content.clientWidth : 1;
      primary.scrollToPosition(
        primary.scrollPosition() + (event.deltaX * unit) / primary.options().barSpacing,
        false,
      );
      return;
    }
    start(event);
    finish();
  };
  content.addEventListener('pointerdown', start, true);
  content.addEventListener('wheel', wheel, { capture: true, passive: false });
  window.addEventListener('pointerup', finish, true);
  window.addEventListener('pointercancel', finish, true);
  window.addEventListener('blur', reset);
  root.addEventListener('pointerdown', reset, true);
  root.addEventListener('wheel', reset, true);
  primary.subscribeVisibleLogicalRangeChange(schedule);
  primary.subscribeSizeChange(schedule);
  secondary.subscribeVisibleLogicalRangeChange(onSecondary);
  resize.observe(content);
  schedule();
  return () => {
    resize.disconnect();
    reset();
    window.removeEventListener('pointerup', finish, true);
    window.removeEventListener('pointercancel', finish, true);
    window.removeEventListener('blur', reset);
    cancelAnimationFrame(frame);
    content.removeEventListener('pointerdown', start, true);
    content.removeEventListener('wheel', wheel, true);
    root.removeEventListener('pointerdown', reset, true);
    root.removeEventListener('wheel', reset, true);
    primary.unsubscribeVisibleLogicalRangeChange(schedule);
    primary.unsubscribeSizeChange(schedule);
    secondary.unsubscribeVisibleLogicalRangeChange(onSecondary);
  };
}
