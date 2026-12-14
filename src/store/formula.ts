import { isAvailableSavedFormula, type FormulaProfile } from '@/dsl/profile';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { RuleType } from '@/dsl/ruleTypes';

export interface SavedFormula {
  validation_error?: string;
  formula_profile?: FormulaProfile | '';
  id: string;
  name: string;
  rule_type: RuleType;
  expression: string;
  description: string;
  visibility: number;
  created_at: number;
  updated_at: number;
}

interface FormulaStore {
  formulas: SavedFormula[];
  add: (f: Omit<SavedFormula, 'id' | 'visibility' | 'created_at' | 'updated_at'> & { visibility?: number }) => string;
  update: (id: string, patch: Partial<Omit<SavedFormula, 'id' | 'created_at'>>) => void;
  remove: (id: string) => void;
  getByType: (type: RuleType) => SavedFormula[];
}

// Client-side formula library. The backend has no formula entity today
// (the formula engine only validates/compiles; strategy versions store
// rules as strings). This store gives us the workshop UX now; when the
// backend adds a formula CRUD service, the store API swaps underneath
// with no page changes.
const seedFormulas: SavedFormula[] = [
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

function uid() {
  return `f-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const useFormulaStore = create<FormulaStore>()(
  persist(
    (set, get) => ({
      formulas: seedFormulas,
      add: (f) => {
        const id = uid();
        const now = Date.now();
        set((s) => ({
          formulas: [
            ...s.formulas,
            { ...f, visibility: f.visibility ?? 1, id, created_at: now, updated_at: now },
          ],
        }));
        return id;
      },
      update: (id, patch) =>
        set((s) => ({
          formulas: s.formulas.map((f) =>
            f.id === id ? { ...f, ...patch, updated_at: Date.now() } : f,
          ),
        })),
      remove: (id) =>
        set((s) => ({ formulas: s.formulas.filter((f) => f.id !== id) })),
      getByType: (type) => get().formulas.filter((f) => f.rule_type === type && isAvailableSavedFormula(f)),
    }),
    { name: 'quantlab-formulas' },
  ),
);
