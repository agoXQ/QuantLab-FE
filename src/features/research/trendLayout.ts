import { money, percent, type Trend, type Move } from './trendModel';
type Row = { label: string; color: string; move?: Move };
type Mark = { i: number; above: boolean; rows: Row[] };
const mint = '#50e3c2',
  red = '#ff8997',
  ice = '#bedaff';
function annotations(t: Trend) {
  const groups = new Map<number, Mark>();
  function add(i: number, above: boolean, label: string, color: string, move?: Move) {
    const mark = groups.get(i) ?? { i, above, rows: [] as Row[] };
    mark.rows.push({ label, color, move });
    groups.set(i, mark);
  }
  const zero = t.hasBase ? '0.00%' : '—';
  add(t.rise?.end ?? t.high, true, '最大涨幅 ' + (t.rise ? percent(t.rise.rate) : zero), mint, t.rise);
  if (!t.mismatch)
    add(t.fall?.end ?? t.low, false, '最大回撤 ' + (t.fall ? percent(t.fall.rate) : zero), red, t.fall);
  add(t.high, true, '最高 ' + money(t.points[t.high].total_asset), 'var(--fg)');
  add(t.low, false, '最低 ' + money(t.points[t.low].total_asset), 'var(--fg)');
  if (t.fall)
    add(
      t.fall.end,
      false,
      t.recoveryDays != null ? t.recoveryDays + ' 天收复前高' : '截至期末未收复',
      'var(--soft)',
      t.fall,
    );
  add(
    t.last,
    t.points[t.last].total_asset > t.points[t.high].total_asset * 0.8,
    '期末 ' + money(t.points[t.last].total_asset),
    ice,
  );
  return Array.from(groups.values());
}
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
export function layout(t: Trend, values: (number | null)[], width: number) {
  const small = width < 520;
  const ctx = document.createElement('canvas').getContext('2d')!;
  const font = small ? 11 : 13,
    lh = font + 6;
  ctx.font = '600 ' + font + 'px ' + getComputedStyle(document.body).fontFamily;
  let lo = t.points[t.low].total_asset,
    hi = t.points[t.high].total_asset;
  for (const v of values)
    if (v != null) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  const margin = (hi - lo) * 0.06 || Math.max(1, hi * 0.05);
  lo = Math.max(0, lo - margin);
  hi += margin;
  const amount = (value: number) => (value / 10000).toFixed(hi - lo < 100000 ? 2 : 0);
  const left = Math.max(32, Math.ceil(ctx.measureText(amount(hi)).width) + 10),
    right = width - 10;
  const x = (i: number) => left + ((right - left) * i) / t.last;
  // Pack annotation groups into lanes outside the price area. A second
  // lane increases the canvas height instead of pushing labels off-screen.
  const placed: { l: number; r: number; offset: number; h: number; above: boolean }[] = [];
  const marks = annotations(t).map((mark) => {
    const w = Math.min(width - 8, Math.max(...mark.rows.map((row) => ctx.measureText(row.label).width)) + 12);
    const h = mark.rows.length * lh + 4;
    const anchor = x(mark.i);
    let best = { l: 0, offset: Infinity, score: Infinity };
    for (const shift of [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75]) {
      const l = clamp(anchor - w / 2 + shift * w, 4, width - w - 4);
      let offset = 0;
      for (const b of placed)
        if (b.above === mark.above && l < b.r + 4 && l + w + 4 > b.l)
          offset = Math.max(offset, b.offset + b.h + 3);
      const score = offset + Math.abs(l + w / 2 - anchor) * 0.36;
      if (score < best.score) best = { l, offset, score };
    }
    const box = { l: best.l, r: best.l + w, h, offset: best.offset, above: mark.above };
    placed.push(box);
    return { ...mark, ...box, cx: best.l + w / 2, anchor: clamp(anchor, best.l + 6, best.l + w - 6) };
  });
  const marginFor = (above: boolean) =>
    Math.max(0, ...placed.map((b) => (b.above === above ? b.offset + b.h : 0))) + 12;
  const top = marginFor(true),
    bottom = top + (small ? 150 : 188);
  const height = bottom + marginFor(false) + 24;
  const y = (value: number) => bottom - ((value - lo) / (hi - lo)) * (bottom - top);
  const Y = (i: number) => y(t.points[i].total_asset);
  function path(start: number, end: number) {
    let d = 'M' + x(start) + ',' + Y(start);
    for (let i = start + 1; i <= end; i++) d += 'L' + x(i) + ',' + Y(i);
    return d;
  }
  let baseline = '',
    pen = false;
  values.forEach((v, i) => {
    if (v != null) baseline += (pen ? 'L' : 'M') + x(i) + ',' + y(v);
    pen = v != null;
  });
  const moves = [
    { move: t.rise, color: mint },
    { move: t.fall, color: red },
  ]
    .flatMap(({ move, color }) => (move ? [{ move, color, d: path(move.start, move.end) }] : []))
    .sort((a, b) => b.move.end - b.move.start - (a.move.end - a.move.start));
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const count = Math.min(t.last + 1, Math.max(2, Math.floor((right - left) / 110)));
  const dates = Array.from({ length: count }, (_, i) => Math.round((t.last * i) / (count - 1)));
  return {
    height,
    x,
    y,
    Y,
    top,
    bottom,
    left,
    right,
    marks,
    lh,
    font,
    path: path(0, t.last),
    moves,
    baseline,
    ticks,
    dates,
    amount,
  };
}
