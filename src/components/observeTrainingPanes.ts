import type { IChartApi } from 'lightweight-charts';
import { multiPane } from './multiPane';

// The price chart keeps an empty row above its time axis. Position the scroll
// container against that row, without changing the chart's internal DOM.
export function observeTrainingPanes(
  canvas: HTMLElement,
  content: HTMLElement,
  main: IChartApi,
  sub: IChartApi,
  ids: string[],
  updateMarkers: () => void,
) {
  const parent = canvas.parentElement!;
  const viewport = content.parentElement!;
  const labels = [...content.querySelectorAll<HTMLElement>('.tw-pane-heading')];
  let frame = 0;
  let applied = '';
  let previousHeights = '';
  // Keep the first visible indicator when rows are reordered or remeasured.
  let restore = true;
  const remember = () => {
    if (restore) return;
    const idx = labels.reduce((last, label, i) => (label.offsetTop <= viewport.scrollTop + 1 ? i : last), 0);
    viewport.dataset.firstPane = ids[idx];
  };
  viewport.addEventListener('scroll', remember);
  const measure = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(layout);
  };
  const observer = new ResizeObserver(measure);
  function layout() {
    const [price, slot] = main.panes();
    const rows = sub.panes();
    const elements = rows.map((row) => row.getHTMLElement());
    const priceRect = price?.getHTMLElement()?.getBoundingClientRect();
    const slotRect = slot?.getHTMLElement()?.getBoundingClientRect();
    if (!priceRect || !slotRect || elements.some((el) => !el) || rows.length !== labels.length) {
      measure();
      return;
    }
    const canvasRect = canvas.getBoundingClientRect();
    const offset = canvasRect.top - parent.getBoundingClientRect().top + parent.scrollTop;
    const rects = elements.map((el) => el!.getBoundingClientRect());
    const sizes = multiPane(
      parent.clientHeight - offset,
      main.timeScale().height(),
      labels.map((label) => label.getBoundingClientRect().height),
      slotRect.top - priceRect.bottom,
      rects[1].top - rects[0].bottom,
    );
    if (!sizes || !canvasRect.width) return;
    const key = JSON.stringify(sizes);
    if (applied !== key) {
      restore = true;
      applied = key;
      canvas.style.minHeight = sizes.height + 'px';
      content.style.height = sizes.content + 'px';
      price.setStretchFactor(sizes.main);
      slot.setStretchFactor(sizes.viewport);
      rows.forEach((row, i) => row.setStretchFactor(sizes.panes[i].height));
      previousHeights = '';
      viewport.classList.toggle('tw-overflow', sizes.visible < rows.length);
      sub.applyOptions({
        handleScale: { mouseWheel: sizes.visible === rows.length },
        handleScroll: { mouseWheel: sizes.visible === rows.length },
      });
      measure();
    }
    const heights = rows.map((row) => row.getHeight());
    const next = heights.join();
    if (previousHeights !== next && heights.every((h, i) => h > sizes.panes[i].top + sizes.panes[i].bottom)) {
      previousHeights = next;
      rows.forEach((row, i) => {
        const { top, bottom } = sizes.panes[i];
        const scaleMargins = { top: top / heights[i], bottom: bottom / heights[i] };
        row.priceScale('right').applyOptions({ scaleMargins });
        if (ids[i] === 'margin') row.priceScale('balance').applyOptions({ scaleMargins });
      });
    }
    viewport.style.top = slotRect.top - canvasRect.top + 'px';
    viewport.style.height = slotRect.height + 'px';
    const y = rects[0].top;
    labels.forEach((label, i) => {
      label.style.top = rects[i].top - y + 'px';
      observer.observe(elements[i]!);
    });
    if (heights.every((h, i) => Math.abs(h - sizes.panes[i].height) <= 1)) {
      viewport.style.visibility = 'visible';
      if (restore) {
        const idx = ids.findIndex((id) => id === viewport.dataset.firstPane);
        if (idx >= 0) viewport.scrollTop = labels[idx].offsetTop;
        restore = false;
        remember();
      }
    }
    updateMarkers();
  }
  [parent, ...parent.children, content, ...labels].forEach((el) => observer.observe(el));
  main.timeScale().subscribeSizeChange(measure);
  measure();
  return () => {
    viewport.removeEventListener('scroll', remember);
    observer.disconnect();
    cancelAnimationFrame(frame);
    main.timeScale().unsubscribeSizeChange(measure);
    canvas.style.removeProperty('min-height');
  };
}
