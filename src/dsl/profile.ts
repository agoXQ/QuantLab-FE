import { isAvailableFormula } from './availability';

export const QUANTLAB_PROFILE = 'quantlab_v1';
export const TDX_DAILY_PROFILE = 'tdx_daily_v1';

export type FormulaProfile = typeof QUANTLAB_PROFILE | typeof TDX_DAILY_PROFILE;

export const FORMULA_PROFILE_OPTIONS: { value: FormulaProfile; label: string }[] = [
  { value: QUANTLAB_PROFILE, label: 'QuantLab 原口径' },
  { value: TDX_DAILY_PROFILE, label: '通达信日线兼容' },
];

export function resolveFormulaProfile(profile?: FormulaProfile | ''): FormulaProfile {
  return profile || QUANTLAB_PROFILE;
}

export function formulaProfileLabel(profile?: FormulaProfile | ''): string {
  const value = resolveFormulaProfile(profile);
  return FORMULA_PROFILE_OPTIONS.find(option => option.value === value)?.label ?? value;
}

export function isAvailableSavedFormula(formula: { formula_profile?: FormulaProfile | ''; expression: string }): boolean {
  return resolveFormulaProfile(formula.formula_profile) !== QUANTLAB_PROFILE || isAvailableFormula(formula.expression);
}
