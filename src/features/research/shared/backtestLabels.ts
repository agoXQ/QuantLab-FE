import { createElement } from 'react';

const jobs = {
  CREATED: '已创建', QUEUED: '排队中', RUNNING: '运行中',
  COMPLETED: '已完成', SUCCESS: '已完成', FAILED: '失败', CANCELLED: '已取消',
};
const orders = {
  PENDING: '待成交', FILLED: '已成交', REJECTED: '已拒绝', CANCELED: '已取消', CANCELLED: '已取消',
};
const sides = { BUY: '买入', SELL: '卖出' };
const actions = { ...sides, HOLD: '观望' };

function original(title: string, raw: string) {
  return createElement('details', { style: { display: 'inline-block' } },
    createElement('summary', null, title), createElement('code', null, raw));
}

function label(names: Record<string, string>, value?: string, unknown = '未知状态') {
  const code = String(value ?? '');
  if (!code.trim()) return '—';
  return Object.hasOwn(names, code) ? names[code] : original(unknown, code);
}

export const jobLabel = (value?: string) => label(jobs, value);
export const orderLabel = (value?: string) => label(orders, value);
export const sideLabel = (value?: string) => label(sides, value, '未知方向');
export const signalLabel = (value?: string) => label(actions, value, '未知方向');
export const sideColor = (side?: string) => side === 'BUY' ? 'green' : side === 'SELL' ? 'red' : 'default';

export function jobColor(status?: string) {
  if (status === 'SUCCESS' || status === 'COMPLETED') return 'green';
  if (status === 'FAILED') return 'red';
  if (status === 'RUNNING' || status === 'QUEUED') return 'processing';
  if (status === 'CANCELLED') return 'orange';
  return 'default';
}

const translation: Record<string, string> = {
  entry: '建仓',
  add: '加仓',
  trim: '减仓',
  exit: '清仓',
  liquidate: '强制清仓',
  rebalance: '调仓',
  rotate_out: '换股移出',
  entry_condition_false: '未满足买入条件',
  held_or_pending: '持有或待成交',
  below_lot: '不足一手',
  no_price: '无报价',
  no_budget: '无可用预算',
  not_selected: '未入选',
  budget_gap: '超出预算',
  buy_rule: '买入规则',
  sell_rule: '卖出规则',
  ranking_rule: '排序规则',
  no_bar: '无有效行情',
  halted: '停牌',
  limit_up: '涨停',
  limit_down: '跌停',
};

export function reason(raw?: string) {
  const text = String(raw ?? '');
  if (!text.trim()) return '—';
  const match = /^([a-z][a-z0-9_]*)(?::\s*([1-9]\d*))?(?: target=(\d+))?$/.exec(text);
  if (!match) return text;
  const [, action, batch, target] = match;
  // 只有明确的协议后缀能区分未知系统动作与普通备注。
  if (!Object.hasOwn(translation, action)) return target ? original('其他原因', text) : text;
  if (batch && !['entry', 'add', 'trim'].includes(action)) return text;
  return (batch ? `第 ${batch} 批` : '') + translation[action] + (target ? `（目标 ${target} 股）` : '');
}

export const decisionModes: Record<string, string> = { signal: '信号交易', rotate: '换股', weight: '仅调整权重' };

export function daily(raw = '') {
  const match = /^v1:(signal|weight|rotate) select=(true|false) freeze=(true|false) exit=(true|false)$/.exec(
    raw,
  );
  if (!match) return raw || '—';
  return [
    decisionModes[match[1]],
    match[2] === 'true' ? '执行选股' : '跳过选股',
    match[3] === 'true' && '禁止增仓',
    match[4] === 'true' && '强制清仓',
  ]
    .filter(Boolean)
    .join(' · ');
}
