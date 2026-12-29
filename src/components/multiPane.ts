// CSS pixels. Both chart canvases are sized to even heights by lightweight-charts.
const evenUp = (height: number) => Math.ceil(height / 2) * 2;
const evenDown = (height: number) => Math.floor(height / 2) * 2;
const minMain = 190;

export function multiPane(
  height: number,
  axis: number,
  headers: readonly number[],
  separator = 1,
  innerSeparator = 1,
) {
  if (headers.length < 2 || [height, axis, ...headers].some((h) => !Number.isFinite(h) || h <= 0))
    return null;

  const panes = headers.map((header) => {
    const top = Math.ceil(header) + 2;
    const bottom = 3;
    // Allow 2px for rounding when chart weights become physical rows.
    return { height: top + 80 + bottom + 2, top, bottom };
  });
  const total = panes.reduce((sum, pane) => sum + pane.height, 0) + (panes.length - 1) * innerSeparator;
  panes[panes.length - 1].height += evenUp(total) - total;

  // A wrapped title can make the last group taller than the first.
  function windowHeight(count: number) {
    let tallest = 0;
    for (let i = 0; i <= panes.length - count; i++) {
      const rows = panes.slice(i, i + count).reduce((sum, pane) => sum + pane.height, 0);
      tallest = Math.max(tallest, rows + (count - 1) * innerSeparator);
    }
    return evenUp(tallest);
  }

  const fixed = axis + separator;
  const canvas = Math.max(evenDown(height), evenUp(fixed + minMain + windowHeight(1)));
  const available = canvas - fixed - minMain;
  let visible = panes.length;
  while (visible > 1 && windowHeight(visible) > available) visible--;

  // Equal growth keeps all scroll positions valid. The price pane takes the remainder.
  const minimum = windowHeight(visible);
  const extra = evenDown((available - minimum) / (visible + 2.1));
  const viewport = minimum + visible * extra;
  for (const pane of panes) pane.height += extra;
  return {
    height: canvas,
    main: canvas - fixed - viewport,
    viewport,
    content: evenUp(total) + panes.length * extra,
    visible,
    panes,
  };
}
