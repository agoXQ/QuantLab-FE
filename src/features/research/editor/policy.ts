import type { DecisionPolicy, EquityPoint, PerformanceReport } from '@/types';

export function defaults() {
  const end = new Date();
  const start = new Date(end);
  start.setFullYear(start.getFullYear() - 1);
  const iso = (d: Date) => d.toLocaleDateString('sv-SE');
  return {
    start: iso(start),
    end: iso(end),
    max: '5',
    budget: '',
    steps: '100',
    add: '',
    trim: '',
    ratio: '',
    mode: '',
    period: 'weekly',
    freeze: '',
    exit: '',
  };
}
export type Settings = ReturnType<typeof defaults>;
export type Key = keyof Settings;
export class Invalid extends Error {
  field: Key;
  constructor(key: Key, message: string) {
    super(message);
    this.field = key;
  }
}
function pct(field: Key, text: string) {
  const n = Number(text);
  if (!(n > 0 && n <= 100)) throw new Invalid(field, '比例须大于 0 且不超过 100%');
  return n / 100;
}
export function encode(v: Settings) {
  if (
    !v.start ||
    !v.end ||
    v.start >= v.end ||
    ![v.start, v.end].every(
      (d) => Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
    )
  )
    throw new Invalid('start', '请选择有效的起止日期，结束日须晚于开始日');
  return { start_date: v.start, end_date: v.end, ...encodePolicy(v) };
}
type PolicyFields = Omit<Settings, 'start' | 'end'>;
function encodePolicy(v: PolicyFields) {
  const max = Number(v.max);
  if (!Number.isInteger(max) || max < 1 || max > 2147483647) throw new Invalid('max', '持仓数量须为正整数');
  const steps = v.steps.split('/').map((s) => pct('steps', s));
  if (Math.abs(steps.reduce((a, b) => a + b, 0) - 1) >= 1e-9)
    throw new Invalid('steps', '各批次比例之和须为 100%');
  if (steps.length > 1 !== Boolean(v.add.trim()))
    throw new Invalid('add', '分批建仓须填写加仓条件，一次建仓请留空');
  if (Boolean(v.trim.trim()) !== Boolean(v.ratio)) throw new Invalid('trim', '减仓条件与比例须同时填写');
  const freeze = v.freeze ? pct('freeze', v.freeze) : undefined;
  const exit = v.exit ? pct('exit', v.exit) : undefined;
  if (freeze && exit && freeze > exit) throw new Invalid('freeze', '禁止增仓阈值不能高于强平阈值');
  if (!['', 'rotate', 'weight'].includes(v.mode) || !['daily', 'weekly', 'monthly'].includes(v.period))
    throw new Invalid('mode', '未知调仓配置');
  const decision_policy: DecisionPolicy = {
    version: 1,
    max_positions: max,
    budget_ratio: v.budget ? pct('budget', v.budget) : 1 / max,
    steps,
    add_rule: v.add.trim() || undefined,
    trim_rule: v.trim.trim() || undefined,
    trim_ratio: v.ratio ? pct('ratio', v.ratio) : undefined,
    rebalance: (v.mode as DecisionPolicy['rebalance']) || undefined,
    freeze_drawdown: freeze,
    liquidate_drawdown: exit,
  };
  return {
    decision_policy,
    rebalance_period: v.period as 'daily' | 'weekly' | 'monthly',
  };
}
type Snapshot = {
  decision_policy?: DecisionPolicy;
  rebalance_period?: string;
  start_date: string;
  end_date: string;
};
export function restore(w: Snapshot): Settings | undefined {
  const p = w.decision_policy;
  if (p?.version !== 1 || !Array.isArray(p.steps) || !p.budget_ratio) return;
  const percent = (x?: number) => (x ? String(Number((x * 100).toPrecision(14))) : '');
  const settings = {
    start: w.start_date,
    end: w.end_date,
    max: String(p.max_positions),
    budget: percent(p.budget_ratio),
    steps: p.steps.map(percent).join('/'),
    add: p.add_rule || '',
    trim: p.trim_rule || '',
    ratio: percent(p.trim_ratio),
    mode: p.rebalance || '',
    period: w.rebalance_period || 'weekly',
    freeze: percent(p.freeze_drawdown),
    exit: percent(p.liquidate_drawdown),
  };
  try {
    encode(settings);
    return settings;
  } catch {
    return;
  }
}
export function signature(v?: Settings) {
  if (!v) return '';
  try {
    return JSON.stringify(encode(v), (_, n) => (typeof n === 'number' ? Number(n.toPrecision(12)) : n));
  } catch {
    return 'invalid';
  }
}
export function usable(report?: PerformanceReport) {
  return !!report?.equity_curve?.some(
    (p) => p.trade_date && Number.isFinite(p.nav) && Number.isFinite(p.return_rate),
  );
}
export function compare(a: EquityPoint[], b: EquityPoint[]) {
  const index = (rows: EquityPoint[]) =>
    new Map(
      rows
        .filter((x) => x.trade_date && Number.isFinite(x.return_rate))
        .map((x) => [x.trade_date, x.return_rate]),
    );
  const x = index(a),
    y = index(b);
  return [...new Set([...x.keys(), ...y.keys()])]
    .sort()
    .map((date) => ({ date, first: x.get(date) ?? null, second: y.get(date) ?? null }));
}

export type Template = { name: string; policy: PolicyFields };
function pickPolicy(v: PolicyFields): PolicyFields {
  const { max, budget, steps, add, trim, ratio, mode, period, freeze, exit } = v;
  const policy = { max, budget, steps, add, trim, ratio, mode, period, freeze, exit };
  if (Object.values(policy).some((x) => typeof x !== 'string')) throw Error('模板字段不完整');
  encodePolicy(policy);
  return policy;
}
const basePolicy = pickPolicy(defaults());
export const presets: Template[] = [
  { name: '均仓建仓', policy: basePolicy },
  { name: '分批建仓', policy: { ...basePolicy, steps: '40/30/30', add: 'CLOSE > MA(CLOSE, 5)' } },
  { name: '保守风控', policy: { ...basePolicy, budget: '10', freeze: '8', exit: '15' } },
];
export function templateStore(uid: number, storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  const key = 'quantlab:backtest-templates:v1:' + uid;
  function list(): Template[] {
    try {
      const rows: Template[] = JSON.parse((storage ?? localStorage).getItem(key) ?? '[]');
      const names = new Set(presets.map((t) => t.name));
      return rows.map(({ name, policy }) => {
        if (typeof name !== 'string' || !name.trim() || names.has(name)) throw Error();
        names.add(name);
        return { name, policy: pickPolicy(policy) };
      });
    } catch {
      throw Error('无法读取本机模板，仍可手动配置回测');
    }
  }
  function write(name: string, expected?: Template, next?: Template) {
    if (!name || presets.some((t) => t.name === name)) throw Error('请输入名称，不能使用内置模板名');
    const rows = list();
    const existing = rows.find((t) => t.name === name);
    if (JSON.stringify(existing) !== JSON.stringify(expected)) throw Error('模板已变更，请重新打开后确认');
    const rest = rows.filter((t) => t.name !== name);
    try {
      (storage ?? localStorage).setItem(key, JSON.stringify(next ? [next, ...rest] : rest));
    } catch {
      throw Error('无法写入本机模板，请检查浏览器存储权限和空间');
    }
  }
  return {
    list,
    put(raw: string, value: Settings, expected?: Template) {
      const name = raw.trim();
      write(name, expected, { name, policy: pickPolicy(value) });
    },
    remove(t: Template) {
      write(t.name, t);
    },
  };
}
