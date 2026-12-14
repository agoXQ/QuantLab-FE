// CSS pixels, excluding the time axis and separator. Extra pixels absorb chart rounding.
export function singlePane(available: number, header: number) {
  const top = Math.ceil(header) + 4;
  const bottom = 6;
  const sub = Math.max(128, top + 80 + 2 + bottom);
  return { main: Math.max(222, Math.floor(available - sub)), sub, top, bottom };
}

export function volumeTick(value: number) {
  if (Math.abs(value) < 10000) return String(Math.round(value));
  return Number((value / 10000).toFixed(2)) + '万';
}
