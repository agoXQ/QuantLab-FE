import type { IChartApi } from 'lightweight-charts';

// Budget from the chart's actual plot, never from a handset or screen class.
// Keep overlay titles outside the data rectangle even if a legend wraps.
export function sizeQuotePlot(chart: IChartApi, canvas: HTMLElement, lastLayout: string) {
  const panes = chart.panes();
  const titles = [...canvas.querySelectorAll<HTMLElement>('.ql-pane')];
  if (panes.length !== titles.length + 1 || !panes[0].getHeight()) return lastLayout;
  const labels = titles.map(title => Math.ceil(title.getBoundingClientRect().height) + 2);
  if (labels.some(h => h < 3)) return lastLayout;
  const axis = chart.timeScale().height();
  const dividers = panes.slice(1).reduce((sum, pane, i) => {
    const above = panes[i].getHTMLElement(), below = pane.getHTMLElement();
    return sum + (above && below ? Math.max(0, below.getBoundingClientRect().top - above.getBoundingClientRect().bottom) : 1);
  }, 0);
  const small = canvas.clientWidth < 480;
  const main = small ? 236 : 246;
  const subs = labels.map(label => label + (small ? 88 : 96));
  const minimum = Math.ceil(main + subs.reduce((a,b) => a+b, 0) + axis + dividers);
  const extra = Math.max(0, canvas.clientHeight - minimum);
  const heights = [main + (subs.length ? 0.75 : 1) * extra, ...subs.map(h => h + extra * 0.25 / subs.length)];
  const key = [minimum, ...heights, ...labels].join();
  if (key === lastLayout) return key;
  canvas.parentElement?.style.setProperty('--quote-plot-min', minimum + 'px');
  panes.forEach((pane, index) => {
    pane.setStretchFactor(heights[index]);
    const scaleMargins = index
      ? { top: labels[index-1] / heights[index], bottom: 4 / heights[index] }
      : { top: 0.025, bottom: 0.025 };
    pane.priceScale('right').applyOptions({ scaleMargins });
    if (index && titles[index-1].dataset.indicator === 'margin') {
      pane.priceScale('balance').applyOptions({ scaleMargins });
    }
  });
  return key;
}
