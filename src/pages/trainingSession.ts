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

export function isClosing(session: TrainingSession) {
  return session.current_stage === 2 || session.current_stage === 'CLOSE_STAGE';
}

export function trainingProgress(session: TrainingSession, start?: number) {
  const day = start == null ? undefined : session.current_bar_index - start + 1;
  const closing = isClosing(session);
  const last = closing && day != null && day === session.bar_count;
  const stage = closing ? '收盘' : '开盘';
  const current = day == null ? stage : `第 ${day} 天${stage}`;
  const target = last ? '本局结算' : closing ? '次日开盘' : '今日收盘';
  const next = closing && !last && day != null ? `第 ${day + 1} 天开盘` : target;
  return { day, stage, last, target, current, next };
}
