import type { SavedFormula } from '@/api/formula';
export type { SavedFormula } from '@/api/formula';

export const seedFormulas: SavedFormula[] = [
  {
    id: 'seed-price-volume',
    name: '价量趋势选股',
    rule_type: 'stock_select',
    expression: 'CLOSE > MA(CLOSE,20)\nAND VOL > MA(VOL,5)',
    description: '收盘价站上 20 日均线且成交量高于 5 日均量',
    visibility: 1,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'seed-ma-cross-buy',
    name: '均线金叉买入',
    rule_type: 'buy_rule',
    expression: 'CROSS(MA(CLOSE,5), MA(CLOSE,20))',
    description: '5 日均线上穿 20 日均线',
    visibility: 1,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'seed-ma-sell',
    name: '跌破均线卖出',
    rule_type: 'sell_rule',
    expression: 'CLOSE < MA(CLOSE,20)',
    description: '收盘价跌破 20 日均线',
    visibility: 1,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'seed-equal-weight',
    name: '等权仓位',
    rule_type: 'position_rule',
    expression: '0.1',
    description: '每只股票 10% 仓位',
    visibility: 1,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
  {
    id: 'seed-price-roc-rank',
    name: '20 日涨幅排序',
    rule_type: 'ranking_rule',
    expression: 'ROC(CLOSE,20)',
    description: '按 20 日价格涨幅排序',
    visibility: 1,
    created_at: Date.now(),
    updated_at: Date.now(),
  },
];

export type Source = 'shared' | 'draft' | 'cloud' | 'example';
export type Entry = SavedFormula & { source: Source; key: string };
export const legacyKey = 'quantlab-formulas';
export const draftKey = (uid: number) => 'ql-formula-drafts-' + uid;

export function entry(row: SavedFormula, source: Source, uid: number): Entry {
  const scope = source === 'cloud' || source === 'draft' ? uid : null;
  return { ...row, source, key: JSON.stringify([source, scope, row.id]) };
}

export function sourceName(f: Entry) {
  switch (f.source) {
    case 'shared':
      return '本机共享';
    case 'draft':
      return '本机暂存';
    case 'cloud':
      return f.visibility === 2 ? '公开' : '私有';
    case 'example':
      return '系统示例';
  }
}

function original(f: SavedFormula) {
  return seedFormulas.some(
    (s) =>
      f.id === s.id &&
      f.name === s.name &&
      f.expression === s.expression &&
      f.rule_type === s.rule_type &&
      f.description === s.description &&
      f.visibility === s.visibility &&
      (f.formula_profile || 'quantlab_v1') === (s.formula_profile || 'quantlab_v1'),
  );
}

// Parse both deployed formats in place. Never initialize or repair a key on read.
function decode(raw: string | null, shared: boolean) {
  const data = raw === null ? (shared ? { state: { formulas: seedFormulas } } : []) : JSON.parse(raw);
  const rows: SavedFormula[] = shared ? data?.state?.formulas : data;
  if (
    (shared && data?.version != null && data.version !== 0) ||
    !Array.isArray(rows) ||
    rows.some(
      (f) =>
        !f ||
        typeof f.expression !== 'string' ||
        typeof f.name !== 'string' ||
        typeof f.rule_type !== 'string' ||
        (f.description != null && typeof f.description !== 'string'),
    )
  ) {
    throw new Error('公式存储格式异常');
  }
  return { data, rows };
}

type Reader = Pick<Storage, 'getItem'>;
export function readFormulas(storage: Reader, uid: number) {
  const errors: string[] = [];
  function read(key: string, shared: boolean) {
    try {
      return decode(storage.getItem(key), shared).rows;
    } catch {
      errors.push(shared ? '本机共享' : '本机暂存');
      return [];
    }
  }
  const legacy = read(legacyKey, true);
  const drafts = uid ? read(draftKey(uid), false) : [];
  const personal = [
    ...drafts.map((f) => entry(f, 'draft', uid)),
    ...legacy.filter((f) => !original(f)).map((f) => entry(f, 'shared', uid)),
  ].sort((a, b) => b.updated_at - a.updated_at || a.key.localeCompare(b.key));
  const seen = new Set<string>();
  const rows = personal.map((row, i) => {
    // An ambiguous record remains readable. The write path requires a unique original ID.
    if (seen.has(row.key)) return { ...row, key: row.key + '#' + i };
    seen.add(row.key);
    return row;
  });
  return { rows, errors, legacy };
}

export type LocalChange = { remove: Entry; snapshot: string } | { append: SavedFormula };
export function storageKey(change: LocalChange, uid: number) {
  return 'remove' in change && change.remove.source === 'shared' ? legacyKey : draftKey(uid);
}

export function applyLocalChange(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  uid: number,
  change: LocalChange,
) {
  const key = storageKey(change, uid);
  const before = storage.getItem(key);
  const { data, rows } = decode(before, key === legacyKey);
  if ('remove' in change) {
    const { source, id } = change.remove;
    const matches = rows.filter((f) => f.id === id);
    if (
      !id ||
      (source !== 'draft' && source !== 'shared') ||
      matches.length !== 1 ||
      (source === 'shared' && original(matches[0])) ||
      JSON.stringify(entry(matches[0], source, uid)) !== change.snapshot
    )
      throw new Error('公式已变化或无法唯一识别，请刷新后核对');
    rows.splice(rows.indexOf(matches[0]), 1);
  } else {
    if (rows.some((f) => f.id === change.append.id)) throw new Error('已存在相同编号的暂存，请刷新后核对');
    rows.unshift(change.append);
  }
  const after = JSON.stringify(data);
  if (storage.getItem(key) !== before) throw new Error('本地公式已变化，请刷新后核对');
  storage.setItem(key, after);
  if (storage.getItem(key) !== after) throw new Error('无法确认本地写入结果，请刷新后核对');
}
