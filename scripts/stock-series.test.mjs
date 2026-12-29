import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSeries, restoreView, availableThrough, periodStart } from '../src/hooks/stockSeries.ts';

const selection = {period:'week',adjustment:'pre'};
const item = (first,day) => ({
  period_start:first, first_date:first, trade_date:day, completion:'open',
  open:5,high:7,low:4,close:6,raw_close:6,volume:100,amount:null,pre_close:null,pct_chg:null,amplitude:null,
});
const recent = item('2026-12-21','2026-12-23');
const old = item('2026-12-14','2026-12-18');
const response = {
  ...selection, code:'600693.SH',source:'daoshare',version:'42',anchor_date:'2026-12-23',
  effective_to:'2026-12-23',items:[recent],next_before:'2026-12-21',
};
const parse = (page, existing) => parseSeries(page, '600693', selection, '2026-12-23', existing);
test('2.4 cursor joins equal boundary once and rejects changed basis, mismatched code and backward paging', () => {
  const first = parse(response);
  const second = {...response,items:[old,recent],next_before:null};
  const joined = parse(second,first);
  assert.deepEqual(joined.bars.map(b=>b.bar_index), [20261218,20261223]);
  assert.equal(joined.bars[1].amount,undefined);
  for (const bad of [{code:'600693.SZ'},{version:'43'},{anchor_date:'2026-12-22'},{effective_to:'2026-12-24'},
    {period:'day'},{adjustment:'none'},{next_before:'2026-12-21'},{items:[old,{...recent,close:9}]}]) {
    assert.throws(()=>parse({...second,...bad},first), /重新加载/);
  }
  assert.equal(first.bars.length,1);
});
test('2.4 date-anchored windows use actual closing dates, including short weeks across months', () => {
  assert.equal(periodStart('2026-01-01','week'),'2025-12-29');
  assert.equal(availableThrough(undefined,Date.parse('2026-12-23T18:59:59+08:00')), '2026-12-22');
  assert.equal(availableThrough(undefined,Date.parse('2026-12-23T19:00:00+08:00')), '2026-12-23');
  const earlier = item('2026-12-07','2026-12-11');
  const weekly = parse({...response,items:[earlier, old, recent],next_before:null}).bars;
  const daily = ['2026-12-16','2026-12-17'].map(trade_date=>({trade_date}));
  const visibleDates = {from:'2026-12-16',to:'2026-12-17'};
  assert.deepEqual(restoreView(daily,weekly,{visibleDates,crosshairDate:'2026-12-16'}), {
    visibleDates:{from:'2026-12-18',to:'2026-12-23'},crosshairDate:'2026-12-18',
  });
  assert.deepEqual(restoreView(daily, weekly, {visibleDates}).visibleDates,{from:'2026-12-11',to:'2026-12-18'});
});
