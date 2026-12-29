import type { StockMainConfig } from './stockIndicators';

export const preferenceKey = 'ql.stock.main.v1';
export const defaults: StockMainConfig = {
  version: 1, selected: 'ma', ma: [5, 10, 20, 60], ema: [12, 26], boll: { period: 20, multiplier: 2 },
};
type Field = 'period' | 'multiplier';
type Validation<T> = { value: T } | { error: string; field: Field };

export function checkPeriods(text: string): Validation<number[]> {
  const parts = text.split(/[,，]/);
  if (parts.some(x => !x || /\s/.test(x))) return { error: '请填写每个周期，不要留空或输入空格', field: 'period' };
  if (parts.length > 4) return { error: '可设置 1–4 条均线', field: 'period' };
  const values = parts.map(Number);
  if (parts.some(x => !/^\d+$/.test(x)) || values.some(n => n < 1 || n > 250)) {
    return { error: '周期须为 1–250 的整数', field: 'period' };
  }
  if (new Set(values).size !== values.length) return { error: '周期不能重复', field: 'period' };
  return { value: values };
}

export function checkBoll(period: string, multiplier: string): Validation<StockMainConfig['boll']> {
  if (!/^\d+$/.test(period) || +period < 2 || +period > 250) return { error: '周期须为 2–250 的整数', field: 'period' };
  if (!/^\d+(\.\d)?$/.test(multiplier) || +multiplier < 0.1 || +multiplier > 10) {
    return { error: '倍数须为 0.1–10，最多一位小数', field: 'multiplier' };
  }
  return { value: { period: +period, multiplier: +multiplier } };
}

function storedPeriods(value: unknown, original: number[]) {
  if (!Array.isArray(value) || !value.every(n => typeof n === 'number')) return original;
  const checked = checkPeriods(value.join(','));
  return 'value' in checked ? checked.value : original;
}

export function readMainConfig(raw: string | null): StockMainConfig {
  let stored: Partial<StockMainConfig> | null;
  try { stored = JSON.parse(raw ?? 'null'); } catch { return defaults; }
  if (stored?.version !== 1) return defaults;
  const { selected, ma, ema, boll } = stored;
  const checked = typeof boll?.period === 'number' && typeof boll.multiplier === 'number'
    ? checkBoll(String(boll.period), String(boll.multiplier)) : undefined;
  return {
    version: 1,
    selected: selected === 'none' || selected === 'ema' || selected === 'boll' ? selected : 'ma',
    ma: storedPeriods(ma, defaults.ma), ema: storedPeriods(ema, defaults.ema),
    boll: checked && 'value' in checked ? checked.value : defaults.boll,
  };
}
