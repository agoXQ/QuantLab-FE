import type { KLineBar } from '@/types';

export const lessons = [
  { id: 'training', title: '做完第一局 K 线训练', description: '逐根揭开行情，用虚拟资金做一次买卖。', action: '开始试玩' },
  { id: 'backtest', title: '读懂第一份回测报告', description: '用一份完整样例看懂净值、累计收益和最大回撤。', action: '查看示例回测' },
  { id: 'formula', title: '写出第一个选股公式', description: '改变均线周期，看看哪些示例股票符合条件。', action: '试写选股公式' },
] as const;

const prices: [date: string, open: number, high: number, low: number, close: number, volume: number][] = [
  ['01-05', 10.12, 10.35, 10.01, 10.24, 148000],
  ['01-06', 10.22, 10.52, 10.18, 10.46, 148000],
  ['01-07', 10.45, 10.54, 10.31, 10.40, 124000],
  ['01-08', 10.40, 10.78, 10.37, 10.65, 178000],
  ['01-09', 10.60, 10.67, 10.33, 10.43, 121000],
  ['01-12', 10.42, 10.44, 10.08, 10.18, 205000],
  ['01-13', 10.20, 10.55, 10.16, 10.49, 157000],
  ['01-14', 10.53, 10.93, 10.41, 10.85, 168000],
  ['01-15', 10.85, 11.13, 10.71, 11.01, 191000],
  ['01-16', 11.01, 11.08, 10.56, 10.63, 210000],
  ['01-19', 10.61, 10.77, 10.24, 10.35, 185000],
  ['01-20', 10.36, 10.87, 10.34, 10.81, 204000],
];

export const sampleBars: (KLineBar & { close: number; trade_date: string })[] = prices.map(([date, open, high, low, close, volume], index) => ({
  bar_index: index,
  trade_date: `2026-${date}`,
  open,
  high,
  low,
  close,
  volume,
  tradable: true,
  partial: false,
}));

export const sampleInitialCash = 10_000;
export const sampleQuantity = 100;
export const sampleFeeRate = 0.001;
export const sampleBuyIndex = 6;
export const sampleSellIndex = 9;
