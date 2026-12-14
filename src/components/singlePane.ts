// All dimensions in CSS pixels, excluding the time axis and pane separator.
export function singlePane(available: number, header: number, weight: number) {
  const main = Math.ceil(available * weight / (weight + 112));
  const top = Math.ceil(header) + 4;
  const bottom = 6;
  // Allow two extra pixels for chart rounding on high-DPI displays.
  const sub = Math.max(Math.ceil(available - main), top + 80 + 2 + bottom);
  return { main, sub, top, bottom };
}
