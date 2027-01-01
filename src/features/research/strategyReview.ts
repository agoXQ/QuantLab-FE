import type { BacktestJob, StrategyVersion } from '@/types';
import type { Summary } from '@/api/researchHub';

export function parseVersion(params: URLSearchParams) {
  const values = params.getAll('version_id');
  if (!values.length) return undefined;
  const id = Number(values[0]);
  return values.length === 1 && /^[1-9]\d*$/.test(values[0]) && Number.isSafeInteger(id) ? id : null;
}
export function completed(s: string) {
  return s === 'COMPLETED' || s === 'SUCCESS';
}
export function newest(a: BacktestJob | undefined, b: BacktestJob) {
  if (!a) return b;
  if (completed(a.status) !== completed(b.status)) return completed(b.status) ? b : a;
  const delta = (b.finished_at || 0) - (a.finished_at || 0);
  return (delta || b.id - a.id) > 0 ? b : a;
}
export function matchingReport(job: BacktestJob, summaries: Summary[] | null | undefined) {
  return completed(job.status)
    ? summaries?.find(
        (s) =>
          s.has_report &&
          s.job_id === job.id &&
          s.strategy_id === job.strategy_id &&
          s.version_id === job.version_id,
      )
    : undefined;
}
export type RuleView = {
  mode: string;
  text?: string;
  note?: string;
  batches?: { name: string; text?: string; ratio: string }[];
};
function percent(n: number) {
  return Number((n * 100).toFixed(6)) + '%';
}
export function supportedPlan(p: StrategyVersion['trading_plan']) {
  if (!p || p.version !== 2) return false;
  const validSteps = (steps: typeof p.buy_steps) =>
    Array.isArray(steps) &&
    steps.every(
      (s) =>
        s &&
        Number.isFinite(s.ratio) &&
        s.ratio > 0 &&
        s.ratio <= 1 &&
        (!s.expression || typeof s.expression === 'string'),
    );
  return (
    ['direct', 'signal'].includes(p.entry_mode) &&
    ['clear', 'external', 'staged'].includes(p.exit_mode) &&
    ['equal', 'fixed', 'formula'].includes(p.position_mode) &&
    Number.isInteger(p.max_positions) &&
    p.max_positions > 0 &&
    validSteps(p.buy_steps) &&
    p.buy_steps.length > 0 &&
    (!p.rebalance || ['rotate', 'weight'].includes(p.rebalance)) &&
    (!p.period || ['daily', 'weekly', 'monthly'].includes(p.period)) &&
    (p.exit_mode !== 'staged' || (!!p.trim_steps?.length && validSteps(p.trim_steps)))
  );
}
export function rulesFor(v: StrategyVersion): (RuleView | undefined)[] {
  if (v.can_view_formula !== true) return [];
  const p = v.trading_plan;
  const rule = (mode: string, text?: string) => (text?.trim() ? { mode, text } : undefined);
  const rows: (RuleView | undefined)[] = [
    rule('Boolean', v.formula_text),
    rule('公式排序', v.ranking_rule),
    rule('首次建仓', v.buy_rule),
    rule('独立清仓', v.sell_rule),
    rule('仓位公式', v.position_rule),
    rule('调仓公式', v.rebalance_rule),
    rule('个股退出', v.risk_rule),
  ];
  if (!p || !supportedPlan(p)) return rows;
  const direct = p.entry_mode === 'direct';
  const entry = direct ? undefined : v.buy_rule;
  if (p.buy_steps?.length > 1) {
    rows[2] = {
      mode: '分批建仓',
      batches: p.buy_steps.map((s, i) => ({
        name: i ? '加仓 ' + i : '首次建仓',
        ratio: percent(s.ratio),
        text: i ? s.expression : direct ? '入选后直接建仓' : entry,
      })),
    };
  } else rows[2] = { mode: '一次建仓', text: entry, note: direct ? '入选后直接建仓' : undefined };
  rows[3] =
    p.exit_mode === 'external'
      ? { mode: '仅调仓或风控', note: '不设置主动卖出条件' }
      : {
          mode: p.exit_mode === 'staged' ? '分批减仓' : '一次清仓',
          text: v.sell_rule,
          batches:
            p.exit_mode === 'staged'
              ? p.trim_steps?.map((s, i) => ({
                  name: '减仓 ' + (i + 1),
                  ratio: percent(s.ratio),
                  text: s.expression,
                }))
              : undefined,
        };
  rows[4] = {
    mode: { fixed: '固定比例', equal: '按名额等分', formula: '仓位公式' }[p.position_mode],
    note: [
      '最多持有 ' + p.max_positions + ' 只',
      p.position_mode === 'fixed' && p.budget_ratio != null ? '单股预算 ' + percent(p.budget_ratio) : '',
    ]
      .filter(Boolean)
      .join(' · '),
    text: p.position_mode === 'formula' ? v.position_rule : undefined,
  };
  rows[5] = p.rebalance
    ? {
        mode: p.rebalance === 'rotate' ? '换股' : '调整权重',
        text: v.rebalance_rule,
        note:
          !v.rebalance_rule && p.period
            ? { daily: '每日', weekly: '每周', monthly: '每月' }[p.period]
            : undefined,
      }
    : { mode: '关闭', note: '不主动调仓' };
  const limits = [
    p.freeze_drawdown ? '暂停增仓回撤 ' + percent(p.freeze_drawdown) : '',
    p.liquidate_drawdown ? '强制清仓回撤 ' + percent(p.liquidate_drawdown) : '',
  ].filter(Boolean);
  rows[6] =
    limits.length || v.risk_rule
      ? { mode: v.risk_rule ? '个股退出' : '账户风控', text: v.risk_rule, note: limits.join(' · ') }
      : { mode: '关闭', note: '未配置额外风控' };
  return rows;
}
