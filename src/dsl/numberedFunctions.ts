import type { FunctionDefinition } from '@/api/formula';

interface NumberedOption {
  code: string;
  description: string;
}

const finance: NumberedOption[] = [
  { code: '1', description: '总股本（股）' },
  { code: '7', description: '流通股本（股）' },
  { code: '40', description: '流通市值（元）' },
  { code: '46', description: '自由流通股本（股）' },
];

const dailyLimits: NumberedOption[] = [
  { code: '26', description: '官方涨停价（元，未复权）' },
  { code: '27', description: '官方跌停价（元，未复权）' },
];

const dailyAmounts: NumberedOption[] = [
  { code: '93', description: '上一根日 K 线成交额（元）' },
  { code: '94', description: '最近三根日 K 线成交额（元，含当日）' },
];

export function numberedOptions(name: string, functions: FunctionDefinition[]): NumberedOption[] {
  const canonical = name.toUpperCase();
  if (!functions.some((fn) => fn.name === canonical)) return [];
  if (canonical === 'FINANCE') return finance;
  if (canonical === 'DYNAINFO') {
    // FINANCE and the limit-price codes share the DaoShare capability.
    return functions.some((fn) => fn.name === 'FINANCE')
      ? [...dailyLimits, ...dailyAmounts]
      : dailyAmounts;
  }
  return [];
}
