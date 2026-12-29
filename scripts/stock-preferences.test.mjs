import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPeriods, checkBoll, defaults, readMainConfig } from '../src/indicators/stockMainPreferences.ts';

test('4.2 preserve input order and reject empty, five, duplicate, decimal or out-of-range periods', () => {
  assert.deepEqual(checkPeriods('1').value,[1]);
  assert.deepEqual(checkPeriods('10，2,250,1').value,[10,2,250,1]);
  for (const text of ['', ' ', '1, 2', '1,', '1,,2', '1,2,3,4,5', '0', '251', '1,01', '3.5', '2e1']) {
    assert.equal(checkPeriods(text).field,'period',text);
  }
});
test('4.2 BOLL validates decimal text before converting', () => {
  for (const p of ['1','2','250','251','2.0']) for (const m of ['0','0.1','2.5','10','10.1','1.25','1.00','']) {
    const result = checkBoll(p,m);
    if (!['2','250'].includes(p)) assert.equal(result.field,'period');
    else if (!['0.1','2.5','10'].includes(m)) assert.equal(result.field,'multiplier');
    else assert.deepEqual(result.value,{period:+p,multiplier:+m});
  }
});
test('4.2 corrupted values affect only one selection or group', () => {
  const saved = { version:1, selected:'ema', ma:[5,13,34], ema:[8,21], boll:{period:5,multiplier:2.5} };
  assert.deepEqual(readMainConfig(JSON.stringify(saved)),saved);
  for (const [key,value] of Object.entries({selected:'other', ma:['5'], ema:[0], boll:{period:2,multiplier:1.11}})) {
    assert.deepEqual(readMainConfig(JSON.stringify({...saved,[key]:value})),{...saved,[key]:defaults[key]});
  }
  for (const bad of [null,'[','{"version":2}']) assert.deepEqual(readMainConfig(bad),defaults);
});
