import assert from 'node:assert/strict';
import test from 'node:test';
import { mapMinutes, pickMinute, validateCalendar, lastSlot } from '../src/hooks/stockMinutes.ts';

const code='600693.SH', date='2026-12-28', now=date+'T10:00:00+08:00';
const point=(time,volume=10,amount=120)=>({time,volume,amount,price:12});
const read=(items, day=date, pre_close=null)=>mapMinutes({code,date:day,pre_close,items},code,day,now);
test('3.3 five ascending market days, distinct calendar positions, server clipping and exact minute selection',()=>{
  const days=['21','22','24','25','28'].map(d=>({date:'2026-12-'+d,suspended:d==='24'}));
  const calendar={code,days,server_time:now,as_of:date};
  assert.equal(validateCalendar(calendar,code).days.length,5);
  assert.throws(()=>validateCalendar({...calendar,days:days.slice(1)},code));
  assert.throws(()=>validateCalendar({...calendar,days:days.toReversed()},code));
  assert.throws(()=>validateCalendar({...calendar,server_time:date+'T09:25:00+08:00'},code));
  const previous=read([point('09:31',100,1000)],'2026-12-25',10);
  const latest=read([point('09:31'),point('09:33'),point('10:01')]);
  assert.equal(previous.points[0].average,10);
  assert.equal(latest.points[0].average,12);
  assert.equal(latest.points[0].change,undefined);
  assert.equal(latest.points.length,2);
  assert.equal(latest.points[1].average,undefined);
  assert.equal(latest.points[1].start,true);
  assert.equal(latest.gap,true);
  const slots=[undefined,undefined,undefined,previous,latest];
  assert.equal(pickMinute(slots,0.52).point,undefined);
  assert.equal(pickMinute(slots,(4+16/lastSlot)/5).point.average,12);
  assert.equal(pickMinute(slots,(4+17/lastSlot)/5).point,undefined);
});
test('3.3 lunch breaks price and average lines, cumulative volume does not reset',()=>{
  const morning = Array.from({length:120},(_,i)=>{
    const minute=571+i;
    return point(String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0'),1,10);
  });
  const day=read([...morning,point('13:01',120,1440)],'2026-12-25',10);
  assert.equal(day.points.at(-1).start,true);
  assert.equal(day.points.at(-1).average,11);
  assert.ok(Math.abs(day.points.at(-1).change-20)<1e-9);
  assert.equal(read([point('09:31',0,0)]).points[0].average,undefined);
  assert.throws(()=>read([point('09:31'),point('09:31')]));
  assert.throws(()=>read([point('12:01')],'2026-12-25'));
  assert.throws(()=>read([point('09:31',-1)]));
});
test('3.3 detect missing morning close with end-labelled minutes before resuming',()=>{
  const morning = Array.from({length:119},(_,i)=>{
    const minute=571+i;
    return point(String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0'));
  });
  const day=read([...morning,point('13:01')],'2026-12-25');
  assert.equal(day.points.at(-1).average,undefined);
});
