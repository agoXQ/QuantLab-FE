import type { IntradayPoint, IntradaySessions, StockIntraday } from '@/api/marketDashboard';
import { matchesStock, validDay } from './stockSeries.ts';

const open = 9 * 60 + 30;
const noon = 11 * 60 + 30;
const reopen = 13 * 60;
const close = 15 * 60;
const auction = 9 * 60 + 15;
const lunch = 5; // visual break separating the two trading sessions
export const lastSlot = noon - auction + lunch + close - reopen;

export function minuteNumber(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('分时时刻无效');
  return +time.slice(0, 2) * 60 + +time.slice(3);
}

function slot(minute: number) {
  if (minute >= auction && minute <= noon) return minute - auction;
  if (minute >= reopen && minute <= close) return noon - auction + lunch + minute - reopen;
  throw Error('非交易时段');
}

export function validateCalendar(data: IntradaySessions, code: string, to?: string) {
  const now = data.server_time;
  if (!matchesStock(code, data.code, true) || !validDay(data.as_of) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?\+08:00$/.test(now) ||
      !Number.isFinite(Date.parse(now)) || data.as_of !== (to ?? now.slice(0, 10)) ||
      data.as_of > now.slice(0, 10) || !Array.isArray(data.days) || data.days.length !== 5) throw Error('日历不可用');
  let previous = '';
  for (const { date, suspended } of data.days) {
    if (!validDay(date) || date <= previous || date > data.as_of || typeof suspended !== 'boolean' ||
        (date === now.slice(0, 10) && minuteNumber(now.slice(11, 16)) < open)) throw Error('日历日期不可用');
    previous = date;
  }
  return data;
}

export interface Minute extends IntradayPoint {
  date: string;
  slot: number;
  average?: number;
  change?: number;
  rising: boolean;
  start: boolean;
}

export interface MinuteDay {
  points: Minute[];
  gap: boolean;
}

export function mapMinutes(data: StockIntraday, code: string, date: string, now: string): MinuteDay {
  if (!matchesStock(code, data.code, true) || data.date !== date || !validDay(date) ||
      !Array.isArray(data.items) || data.items.length > 360) throw Error('分时数据不一致');
  const until = date === now.slice(0, 10) ? minuteNumber(now.slice(11, 16)) : close;
  const points: Minute[] = [];
  let previous = -1, lastMorning = -1, shares = 0, turnover = 0;
  let endMorning = noon, endAfternoon = close;
  let gap = false;
  const pre = data.pre_close;
  for (const point of data.items) {
    const minute = minuteNumber(point.time);
    if (minute > until || date > now.slice(0, 10)) continue;
    const { price, volume, amount } = point;
    if (![price, volume, amount].every(Number.isFinite) || price <= 0 || volume < 0 || amount < 0 ||
        minute <= previous) throw Error('分钟数据不可用');
    if (minute >= open && minute <= noon) {
      // Both start- and end-labelled minute feeds exist. Do not demand auction minutes.
      if (minute === open) endMorning = noon - 1;
      if (previous < open ? minute > open + 1 : minute > previous + 1) gap = true;
      lastMorning = minute;
    } else if (minute >= reopen) {
      if (minute === reopen) endAfternoon = close - 1;
      if (previous < reopen ? lastMorning < endMorning || minute > reopen + 1 : minute > previous + 1) gap = true;
    }
    shares += volume;
    turnover += amount;
    points.push({
      ...point, date, slot: slot(minute), start: minute !== previous + 1,
      average: !gap && shares > 0 && Number.isFinite(turnover / shares) ? turnover / shares : undefined,
      change: pre && pre > 0 && Number.isFinite(pre) ? (price / pre - 1) * 100 : undefined,
      rising: price >= (points.at(-1)?.price ?? pre ?? price),
    });
    previous = minute;
  }
  // A truncated tail affects completeness, never the averages already earned.
  const elapsed = until > reopen + 1 ? Math.min(endAfternoon, until - 1)
    : Math.min(endMorning, until - 1);
  if (points.length && elapsed > open && previous < elapsed) gap = true;
  if (points.length && until >= close && previous < endAfternoon) gap = true;
  return { points, gap };
}

export function pickMinute(days: (MinuteDay | undefined)[], ratio: number) {
  const position = Math.max(0, Math.min(1, ratio)) * days.length;
  const index = Math.min(days.length - 1, Math.floor(position));
  const target = Math.round((position - index) * lastSlot);
  return { index, point: days[index]?.points.find(p => p.slot === target) };
}
