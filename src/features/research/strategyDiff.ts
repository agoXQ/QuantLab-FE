import { supportedPlan } from './strategyReview.ts';
import { formulaProfileLabel, FORMULA_PROFILE_OPTIONS } from '../../dsl/profile.ts';
import { diffText, normalize, type TextDiff } from './formulaDiff.ts';
import type { StrategyVersion } from '@/types';
export type Pair = [number, number];
type Scope = { versions: StrategyVersion[]; pair?: Pair; notice?: string };
const fields = [
  'formula_text',
  'buy_rule',
  'sell_rule',
  'position_rule',
  'rebalance_rule',
  'risk_rule',
] as const;
function complete(v: StrategyVersion) {
  return (
    fields.every((k) => typeof v[k] === 'string') &&
    !!v.formula_text.trim() &&
    (v.ranking_rule === undefined || typeof v.ranking_rule === 'string')
  );
}
export function comparisonScope(directory: StrategyVersion[], sid: number, previewId?: number): Scope {
  const empty = { versions: [] };
  if (!previewId) return empty;
  const ids = new Set<number>(),
    duplicates = new Set<number>();
  for (const v of directory) {
    if (ids.has(v.id)) duplicates.add(v.id);
    ids.add(v.id);
  }
  const readable = directory.filter(
    (v) =>
      v.strategy_id === sid &&
      v.can_view_formula === true &&
      Number.isSafeInteger(v.id) &&
      v.id > 0 &&
      !duplicates.has(v.id),
  );
  if (!readable.some((v) => v.id === previewId)) return empty;
  const versions = readable.filter(complete);
  const at = versions.findIndex((v) => v.id === previewId);
  if (at < 0 || versions.length < 2)
    return { ...empty, notice: versions.length < readable.length ? '版本数据不完整' : '暂无其他可比较版本' };
  // The directory is newest first, including any verified older deep link.
  const older = versions[at + 1];
  return { versions, pair: older ? [older.id, previewId] : [previewId, versions[at - 1].id] };
}

const names = ['选股', '排序', '买入', '卖出', '仓位', '调仓', '风险', '公式口径'] as const;
type GroupName = (typeof names)[number];
type Value = string | number;
type Field = { label: string; value: Value; kind: 'formula' | 'param' | 'ratio' };
type Group = { fields: Map<string, Field>; unavailable?: string };
const modes: Record<string, string> = {
  signal: '信号建仓',
  direct: '直接建仓',
  external: '仅调仓或风控',
  clear: '一次清仓',
  staged: '分批减仓',
  equal: '等权',
  fixed: '固定比例',
  formula: '公式',
  rotate: '轮换',
  weight: '调权',
  daily: '每日',
  weekly: '每周',
  monthly: '每月',
};
type Plan = NonNullable<StrategyVersion['trading_plan']>;
const planKeys = new Set([
  'version',
  'entry_mode',
  'exit_mode',
  'buy_steps',
  'trim_steps',
  'max_positions',
  'position_mode',
  'budget_ratio',
  'rebalance',
  'period',
  'freeze_drawdown',
  'liquidate_drawdown',
]);
function knownPlan(p: Plan) {
  if (!supportedPlan(p) || Object.keys(p).some((k) => !planKeys.has(k))) return false;
  if (
    ![p.budget_ratio, p.freeze_drawdown, p.liquidate_drawdown].every(
      (x) => x === undefined || (Number.isFinite(x) && x >= 0 && x <= 1),
    )
  )
    return false;
  if (p.trim_steps !== undefined && !Array.isArray(p.trim_steps)) return false;
  const trims = p.trim_steps ?? [];
  if (p.buy_steps.length > 5 || trims.length > 5 || (p.exit_mode === 'staged') !== !!trims.length)
    return false;
  const valid = (s: Plan['buy_steps'][number]) =>
    s &&
    Object.keys(s).every((k) => ['expression', 'ratio', 'label'].includes(k)) &&
    s.ratio > 0 &&
    s.ratio <= 1 &&
    Number.isFinite(s.ratio) &&
    (s.expression === undefined || typeof s.expression === 'string');
  return (
    p.buy_steps.every((s, i) => valid(s) && i > 0 === !!s.expression?.trim()) &&
    trims.every((s) => valid(s) && s.ratio < 1 && !!s.expression?.trim()) &&
    Math.abs(p.buy_steps.reduce((sum, s) => sum + s.ratio, 0) - 1) <= 1e-9
  );
}
function snapshot(v: StrategyVersion, plansComparable: boolean) {
  const groups = new Map<GroupName, Group>();
  for (const name of names) groups.set(name, { fields: new Map() });
  function add(group: GroupName, label: string, value: Value | undefined, kind: Field['kind'] = 'param') {
    if (value === undefined || value === '') return;
    groups
      .get(group)!
      .fields.set(label, { label, kind, value: typeof value === 'string' ? normalize(value) : value });
  }
  add('选股', '选股公式', v.formula_text, 'formula');
  add('排序', '排序公式', v.ranking_rule, 'formula');
  add('买入', '首次建仓条件', v.buy_rule, 'formula');
  add('卖出', '独立清仓条件', v.sell_rule, 'formula');
  add('仓位', '仓位公式', v.position_rule, 'formula');
  add('调仓', '调仓公式', v.rebalance_rule, 'formula');
  add('风险', '个股退出条件', v.risk_rule, 'formula');
  if (!v.formula_profile || FORMULA_PROFILE_OPTIONS.some((o) => o.value === v.formula_profile))
    add('公式口径', '计算口径', formulaProfileLabel(v.formula_profile));
  else groups.get('公式口径')!.unavailable = '未知公式口径';
  const p = v.trading_plan;
  if (!plansComparable) {
    for (const name of names.slice(2, 7)) groups.get(name)!.unavailable = '交易计划未完整比较';
    return groups;
  }
  if (!p) return groups;
  add('买入', '建仓模式', p.entry_mode);
  add('卖出', '退出模式', p.exit_mode);
  p.buy_steps.forEach((s, i) => {
    const name = i ? '加仓 ' + i : '首次建仓';
    if (i) add('买入', name + ' 条件', s.expression, 'formula');
    add('买入', name + ' · 占单股预算', s.ratio, 'ratio');
  });
  p.trim_steps?.forEach((s, i) => {
    const name = '减仓 ' + (i + 1);
    add('卖出', name + ' 条件', s.expression, 'formula');
    add('卖出', name + ' · 占当时持仓', s.ratio, 'ratio');
  });
  add('仓位', '持仓方式', p.position_mode);
  add('仓位', '最大持仓数', p.max_positions);
  add('仓位', '单股预算', p.budget_ratio, 'ratio');
  add('调仓', '调仓方式', p.rebalance);
  add('调仓', '调仓周期', p.period);
  add('风险', '暂停增仓回撤', p.freeze_drawdown, 'ratio');
  add('风险', '强制清仓回撤', p.liquidate_drawdown, 'ratio');
  return groups;
}
function display(f?: Field) {
  if (!f) return '';
  if (f.kind === 'formula') return String(f.value);
  if (f.kind === 'ratio') return Number((Number(f.value) * 100).toFixed(6)) + '%';
  return modes[f.value] ?? String(f.value);
}
function status(left: boolean, right: boolean, changed: boolean) {
  return !changed ? '未变化' : !left ? '新增' : !right ? '移除' : '修改';
}

export function compareVersions(base: StrategyVersion, target: StrategyVersion, cellLimit = 250000) {
  // Don't show a supported version's plan expressions as removals when its peer can't be decoded.
  const plansComparable = [base, target].every((v) => v.trading_plan == null || knownPlan(v.trading_plan));
  const left = snapshot(base, plansComparable),
    right = snapshot(target, plansComparable);
  const budget = { cells: cellLimit };
  const counts = { 新增: 0, 移除: 0, 修改: 0, 未变化: 0, 未比较: 0 };
  const groups = names.map((name) => {
    const a = left.get(name)!,
      b = right.get(name)!;
    const reason = a.unavailable ?? b.unavailable;
    // Walk the longer sequence first to retain the saved order of added steps.
    const first =
      a.fields.size > b.fields.size || (a.fields.size === b.fields.size && base.id < target.id)
        ? a.fields
        : b.fields;
    const keys = new Set([...first.keys(), ...a.fields.keys(), ...b.fields.keys()]);
    const rows = [];
    for (const key of keys) {
      const x = a.fields.get(key),
        y = b.fields.get(key);
      const kind = (x ?? y)!.kind;
      if (reason && kind !== 'formula') continue;
      const changed = x?.value !== y?.value;
      let old = display(x),
        next = display(y);
      if (changed && old === next) {
        old += ' (' + x?.value + ')';
        next += ' (' + y?.value + ')';
      }
      let diff: TextDiff;
      if (base.id < target.id) diff = diffText(old, next, budget);
      else {
        const reverse = diffText(next, old, budget);
        diff = { ...reverse, before: reverse.after, after: reverse.before };
      }
      rows.push({ label: key, kind, status: status(!!x, !!y, changed), ...diff });
    }
    const state = reason
      ? '未比较'
      : status(
          !!a.fields.size,
          !!b.fields.size,
          rows.some((r) => r.status !== '未变化'),
        );
    counts[state]++;
    return { name, status: state, reason, rows };
  });
  return {
    groups,
    counts,
    changed: counts.新增 + counts.修改 + counts.移除,
    cells: cellLimit - budget.cells,
  };
}
