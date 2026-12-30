import type { BacktestOrder } from '../types/index';

const reasons: Record<string, string> = {
  budget_gap: '策略预算不足',
  cash_gap: '可用资金不足',
  position_limit: '已达持仓上限',
  sellable_gap: '可卖数量不足',
  reduced_cash: '按可用资金缩量',
  reduced_budget: '按策略预算缩量',
  reduced_sellable: '按可卖数量缩量',
  halted: '停牌',
  limit_down: '开盘跌停',
  limit_up: '开盘涨停',
  delisted: '证券已退市，委托已取消',
  end_of_range: '回测区间结束',
};

export function settlementSummary(row: BacktestOrder) {
  const x = row.settlement;
  if (x?.version !== 'cash_v1') return null;
  const done = row.filled_qty ?? 0;
  const partial = done > 0 && x.commission && x.stamp_duty && x.slippage && done < row.quantity;
  const status = partial ? '部分成交' : ({ FILLED: '已成交', REJECTED: '已拒绝', CANCELED: '已取消' } as Record<string,string>)[row.status] ?? row.status;
  const reason = reasons[row.reason ?? ''] ?? row.reason;
  const text = [
    reason,
    x.available_before && x.available_after && `可用 ${x.available_before} → ${x.available_after} 元`,
    x.budget_before && x.budget_after && `预算 ${x.budget_before} → ${x.budget_after} 元`,
    partial && `取消 ${row.quantity - done} 股`,
    `现金 ${x.cash_before} → ${x.cash_after} 元`,
    `持仓 ${x.slots_before ?? 0} → ${x.slots_after ?? 0} 只`,
    `持股 ${x.shares_before ?? 0} → ${x.shares_after ?? 0} 股`,
    row.status !== 'CANCELED' && `可卖 ${x.sellable_before ?? 0} → ${x.sellable_after ?? 0} 股`,
    done > 0 && `佣金 ${x.commission} 元 · 印花税 ${x.stamp_duty} 元 · 滑点 ${x.slippage} 元（已含在成交价中）`,
  ].filter(Boolean).join(' · ');
  return { status, text };
}
