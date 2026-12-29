import type { KLineBar } from '@/types';

export type InspectEvent = { kind: 'move' | 'pin'; barIndex: number } | { kind: 'leave' | 'reset' };

const valid = (p?: number) => (p != null && Number.isFinite(p) && p > 0 ? p : null);

// The index is rebuilt only when revealed data changes, including an earlier history page.
export function trainingQuotes(bars: readonly KLineBar[]) {
  const current = bars.at(-1);
  const byIndex = new Map(bars.map((b) => [b.bar_index, b]));
  return (index?: number) => {
    const bar = (index != null ? byIndex.get(index) : undefined) ?? current;
    const previous = bar && byIndex.get(bar.bar_index - 1);
    const prevClose = previous?.partial ? null : valid(previous?.close);
    const price = bar?.partial ? (bar === current ? valid(bar.open) : null) : valid(bar?.close);
    return {
      price,
      changePct: price != null && prevClose != null ? (price / prevClose - 1) * 100 : null,
      barIndex: bar?.bar_index,
      source: bar === current ? 'stage' : 'history',
    };
  };
}

export type Inspection = { scope: string; hover?: number; pin?: number };

export function inspect(state: Inspection, scope: string, event: InspectEvent): Inspection {
  const previous = state.scope === scope ? state : { scope };
  let { hover, pin } = previous;
  switch (event.kind) {
    case 'pin':
      pin = pin === event.barIndex ? undefined : event.barIndex;
      hover = pin;
      break;
    case 'move':
      hover = event.barIndex;
      break;
    case 'leave':
      hover = undefined;
      break;
    case 'reset':
      hover = pin = undefined;
      break;
  }
  return previous.hover === hover && previous.pin === pin ? previous : { scope, hover, pin };
}
