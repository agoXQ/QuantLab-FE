import type { KLineBar, TrainingOrder, TrainingSession, TrainingTrade } from '@/types';

export function mergeBars(incoming: KLineBar[] = [], current: KLineBar[] = []) {
  const byIndex = new Map<number, KLineBar>();
  [...incoming, ...current].forEach((bar, index) => {
    const barIndex = bar.bar_index ?? index;
    byIndex.set(barIndex, { ...bar, bar_index: barIndex });
  });
  return Array.from(byIndex.values()).sort((left, right) => left.bar_index - right.bar_index);
}

export function firstBarIndex(bars: KLineBar[] = []) {
  return bars.length ? Math.min(...bars.map((bar, index) => bar.bar_index ?? index)) : 0;
}

export function mergeSessionBars(
  next: TrainingSession,
  previousBars?: KLineBar[],
  previousHasMore = false,
): TrainingSession {
  const mergedBars = previousBars?.length ? mergeBars(previousBars, next.revealed_bars) : next.revealed_bars;
  return {
    ...next,
    revealed_bars: mergedBars,
    has_more_history: previousHasMore || firstBarIndex(mergedBars) > 0,
  };
}

export function mergeOrders(left: TrainingOrder[] = [], right: TrainingOrder[] = []) {
  const byId = new Map<string, TrainingOrder>();
  [...left, ...right].forEach((order) => byId.set(order.order_id, order));
  return Array.from(byId.values()).sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0));
}

export function mergeTrades(left: TrainingTrade[] = [], right: TrainingTrade[] = []) {
  const byId = new Map<string, TrainingTrade>();
  [...left, ...right].forEach((trade) => byId.set(trade.trade_id, trade));
  return Array.from(byId.values()).sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0));
}

// Gateway JSON may encode protobuf enums as numbers.
export function terminal(session: TrainingSession) {
  return ['COMPLETED', 'BANKRUPT_SETTLED', '4', '7'].includes(String(session.status));
}
