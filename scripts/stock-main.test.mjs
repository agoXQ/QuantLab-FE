import test from 'node:test';
import assert from 'node:assert/strict';
import * as indicators from '../src/indicators/stockIndicators.ts';

const sample = [1,2,3,4,5,6,7,8,9,10,11,12,13];
const calculate = (selection, closes = sample) => {
  const bars = closes.map((close, bar_index) => ({bar_index, close, high:close, low:close}));
  const definition = indicators.stockMainIndicator(selection);
  return indicators.calculateIndicator(definition,bars);
};
test('4.1 MA keeps requested order, readout uses selected week and history extends it', () => {
  const config = {selected:'ma', ma:[5,13,34]};
  const ma = calculate(config);
  assert.deepEqual(ma.map(x => x.label), ['MA5','MA13','MA34']);
  assert.deepEqual(ma.map(x => x.color), ['#f0b90b','#59c7ff','#c49af3']);
  assert.equal(ma[1].values.get(11), null);
  assert.equal(ma[1].values.get(12), 7);
  assert.equal(calculate(config,sample.slice(1))[1].values.get(11), null);
  assert.deepEqual(calculate({selected:'none'}), []);
  for (const [series, expected] of [[[10,6],8],[[5,6],5.5],[[10,12],11]]) {
    assert.equal(calculate({selected:'ma',ma:[2]},series)[0].values.get(1), expected);
  }
});
test('4.1 EMA starts at SMA, BOLL uses sample deviation, training stays unchanged', () => {
  const ema = calculate({selected:'ema',ema:[8,21]});
  assert.deepEqual(ema.map(x=>x.label), ['EMA8','EMA21']);
  assert.equal(ema[0].values.get(6),null);
  assert.equal(ema[0].values.get(7),4.5);
  assert.equal(ema[0].values.get(8),5.5);
  assert.deepEqual(calculate({selected:'boll',boll:{period:3,multiplier:2.5}}).map(x=>x.values.get(2)), [2,4.5,-.5]);
  assert.equal(indicators.mainIndicators.ma.title,'MA(5, 10, 20, 60)');
  assert.equal(indicators.mainIndicators.ema.title,'EMA(12, 26)');
  assert.equal(indicators.mainIndicators.boll.title,'BOLL(20, 2)');
});
