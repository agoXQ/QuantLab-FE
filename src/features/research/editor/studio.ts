import type { PlanStep, TradingPlan } from '@/types';
import type { Settings } from './policy';
import { RULE_TYPES } from '@/dsl/ruleTypes';
export const steps = [0, 6, 1, 2, 3, 4, 5].map((i) => RULE_TYPES[i]);
export const questions = [
  '哪些股票可以入选？',
  '先买哪一只？',
  '如何建仓和加仓？',
  '如何减仓和清仓？',
  '每只股票分多少资金？',
  '什么时候调整组合？',
  '何时限制交易？',
];
export const modes = [
  [],
  ['默认排序', '公式排序'],
  ['一次建仓', '分批建仓'],
  ['一次清仓', '分批减仓', '仅调仓或风控'],
  ['按名额等分', '固定比例', '仓位公式'],
  ['关闭', '换股', '调整权重'],
  ['关闭', '设置风控'],
];
export type Rules = Record<string, string>;
export type Row = { pct: string; expression: string; label?: string };
export const row = (pct: string, expression = ''): Row => ({ pct, expression });
export const fmt = (n: number) => String(+n.toFixed(8));
const pct = (n?: number) => (n ? fmt(n * 100) : '');
const read = (s: PlanStep) => ({ ...row(pct(s.ratio), s.expression), label: s.label });
const write = (r: Row): PlanStep => ({
  ratio: +r.pct / 100,
  expression: r.expression.trim() || undefined,
  label: r.label || undefined,
});
export function init(r: Rules, p?: TradingPlan) {
  const buy = p?.buy_steps?.map(read) ?? [];
  return {
    mode: [
      0,
      +!!r.ranking_rule,
      +(buy.length > 1),
      p?.exit_mode === 'staged' ? 1 : r.sell_rule ? 0 : 2,
      p?.position_mode === 'fixed' ? 1 : r.position_rule ? 2 : 0,
      p?.rebalance === 'rotate' ? 1 : p?.rebalance === 'weight' ? 2 : 0,
      +!!(p?.freeze_drawdown || p?.liquidate_drawdown || r.risk_rule),
    ],
    direct: p ? p.entry_mode === 'direct' : !r.buy_rule,
    buy: buy.length > 1 ? buy : [row('50'), row('50')],
    trim: p?.trim_steps?.length ? p.trim_steps.map(read) : [row('50')],
    slots: String(p?.max_positions ?? 5),
    budget: pct(p?.budget_ratio),
    period: r.rebalance_rule ? 'formula' : (p?.period ?? 'weekly'),
    risk: !!r.risk_rule,
    freeze: pct(p?.freeze_drawdown),
    exit: pct(p?.liquidate_drawdown),
    done: p ? steps.map((_, i) => i) : [],
    step: 0,
    unsupported: !!p && p.version !== 2,
  };
}
export type Studio = ReturnType<typeof init>;
export function importPolicy(s: Studio, v: Settings) {
  const mode = [...s.mode],
    parts = v.steps.split('/');
  mode[2] = +(parts.length > 1);
  if (mode[4] !== 2) mode[4] = v.budget ? 1 : 0;
  mode[5] = v.mode === 'rotate' ? 1 : v.mode === 'weight' ? 2 : 0;
  mode[6] = +!!(s.risk || v.freeze || v.exit);
  return {
    ...s,
    mode,
    slots: v.max,
    budget: v.budget,
    period: v.period,
    freeze: v.freeze,
    exit: v.exit,
    buy: parts.length > 1 ? parts.map((x, i) => row(x, i ? v.add : '')) : s.buy,
    done: [],
  };
}
export function activate(s: Studio, i: number) {
  const mode = [...s.mode];
  if (i === 1 || i === 6) mode[i] = 1;
  if (i === 3 && mode[3] === 2) mode[3] = 0;
  if (i === 4) mode[4] = 2;
  if (i === 5 && !mode[5]) mode[5] = 1;
  return {
    ...s,
    mode,
    direct: i === 2 ? false : s.direct,
    period: i === 5 ? 'formula' : s.period,
    risk: i === 6 || s.risk,
  };
}
export function activeFields(s: Studio) {
  const m = s.mode;
  return [
    true,
    !!m[1],
    !s.direct,
    m[3] !== 2,
    m[4] === 2,
    !!m[5] && s.period === 'formula',
    !!m[6] && s.risk,
  ];
}
export function activeRules(s: Studio | undefined, r: Rules) {
  const fields = s && activeFields(s);
  return Object.fromEntries(
    steps.map(({ field }, i) => [field, !fields || fields[i] ? r[field]?.trim() || '' : '']),
  );
}
export function encodePlan(s: Studio): TradingPlan {
  const m = s.mode;
  return {
    version: 2,
    entry_mode: s.direct ? 'direct' : 'signal',
    exit_mode: m[3] === 1 ? 'staged' : m[3] === 2 ? 'external' : 'clear',
    buy_steps: m[2] ? s.buy.map(write) : [{ ratio: 1 }],
    trim_steps: m[3] === 1 ? s.trim.map(write) : undefined,
    max_positions: +s.slots,
    position_mode: m[4] === 2 ? 'formula' : m[4] ? 'fixed' : 'equal',
    budget_ratio: m[4] === 1 ? +s.budget / 100 : undefined,
    rebalance: m[5] === 1 ? 'rotate' : m[5] === 2 ? 'weight' : undefined,
    period: m[5] && s.period !== 'formula' ? (s.period as TradingPlan['period']) : undefined,
    freeze_drawdown: m[6] && s.freeze ? +s.freeze / 100 : undefined,
    liquidate_drawdown: m[6] && s.exit ? +s.exit / 100 : undefined,
  };
}
export const total = (rows: Row[]) => rows.reduce((a, b) => a + Number(b.pct), 0);
export function issue(s: Studio, r: Rules, i: number) {
  const m = s.mode;
  if (s.unsupported) return '无法编辑此计划版本，请升级工作台';
  if (activeFields(s)[i] && !r[steps[i].field]?.trim())
    return (
      '请填写' +
      ['选股公式', '排序公式', '首次建仓条件', '独立清仓条件', '仓位公式', '调仓条件', '个股风险公式'][i]
    );
  if ((i === 2 && m[2]) || (i === 3 && m[3] === 1)) {
    const buy = i === 2,
      rows = buy ? s.buy : s.trim;
    if (buy && Math.abs(total(rows) - 100) > 1e-7) return '建仓比例合计必须为 100%';
    for (const [j, v] of rows.entries()) {
      const name = buy ? (j ? '加仓 ' + j : '建仓') : '减仓 ' + (j + 1);
      if (!(Number(v.pct) > 0 && Number(v.pct) < 100)) return name + ' 比例须大于 0 且小于 100%';
      if ((!buy || j) && !v.expression.trim()) return '请填写' + name + ' 的触发条件';
    }
  }
  if (i === 4) {
    if (!Number.isInteger(+s.slots) || +s.slots < 1 || +s.slots > 2147483647) return '持仓数量须为正整数';
    if (m[4] === 1 && !(+s.budget > 0 && +s.budget <= 100)) return '单股预算须大于 0 且不超过 100%';
  }
  if (i === 6 && m[6]) {
    if (!s.risk && !s.freeze && !s.exit) return '请设置回撤阈值或个股风险公式';
    if ([s.freeze, s.exit].some((v) => v && !(+v > 0 && +v <= 100))) return '回撤阈值须大于 0 且不超过 100%';
    if (s.exit && +s.freeze > +s.exit) return '暂停增仓阈值不能高于强制清仓阈值';
  }
  return '';
}
export function summaries(s: Studio, r: Rules) {
  const m = s.mode;
  return [
    r.formula_text || '待填写',
    modes[1][m[1]],
    (s.direct ? '直接' : '信号') +
      '建仓 · ' +
      (m[2] ? s.buy.map((v) => v.pct || '?').join('/') + '%' : '100%'),
    m[3] === 1 ? s.trim.length + ' 次减仓 + 清仓' : modes[3][m[3]],
    s.slots + ' 只 · ' + (m[4] === 1 ? s.budget + '%' : modes[4][m[4]]),
    modes[5][m[5]] +
      (m[5]
        ? ' · ' + ({ daily: '每日', weekly: '每周', monthly: '每月', formula: '公式触发' } as Rules)[s.period]
        : ''),
    m[6]
      ? [s.freeze && '暂停 ' + s.freeze + '%', s.exit && '强平 ' + s.exit + '%', s.risk && '个股退出']
          .filter(Boolean)
          .join(' · ') || '待设置'
      : '关闭',
  ];
}

export function canonical(p: TradingPlan) {
  const step = (s: TradingPlan['buy_steps'][number]) => [s.ratio, s.expression || '', s.label || ''];
  return [
    p.version,
    p.entry_mode,
    p.exit_mode,
    p.position_mode,
    p.max_positions,
    p.budget_ratio || 0,
    p.rebalance || '',
    p.period || '',
    p.freeze_drawdown || 0,
    p.liquidate_drawdown || 0,
    p.buy_steps.map(step),
    p.trim_steps?.map(step) ?? [],
  ];
}
export function planSignature(p: TradingPlan, start: string, end: string) {
  return JSON.stringify([canonical(p), start, end], (_, n) =>
    typeof n === 'number' ? +n.toPrecision(12) : n,
  );
}
