import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, encode, restore, usable, compare } from '../src/features/research/editor/policy.ts';
test('1.1 policy round trip', () => {
  const v = {
    ...defaults(),
    steps: '40/30/30',
    add: 'C>O',
    budget: '20',
    trim: 'C<O',
    ratio: '50',
    freeze: '10',
    exit: '20',
    max: '5',
  };
  const wire = encode(v);
  assert.deepEqual(wire.decision_policy.steps, [0.4, 0.3, 0.3]);
  assert.equal(wire.decision_policy.budget_ratio, 0.2);
  assert.deepEqual(encode(restore(wire)), wire);
  assert.equal(restore({}), undefined);
});
test('1.1 reject invalid inputs', () => {
  for (const input of [
    { max: '1.2' },
    { budget: '105' },
    { steps: '40/50', add: 'C>0' },
    { steps: '50/50' },
    { trim: 'C>0' },
    { ratio: '40' },
    { freeze: '15', exit: '5' },
    { start: '2099-12-31' },
  ])
    assert.throws(() => encode({ ...defaults(), ...input }));
});
test('2.1 no fabricated returns', () => {
  assert.equal(usable({ equity_curve: [], total_return: 0 }), false);
  assert.equal(
    usable({ equity_curve: [{ trade_date: '2025-04-01', nav: 1, return_rate: 0 }], total_return: 0 }),
    true,
  );
});
test('2.2 align dates, no filling gaps', () => {
  const p = (d) => ({ trade_date: '2025-04-0' + d, return_rate: 0.01 * d, nav: 1 + 0.01 * d });
  assert.deepEqual(
    compare([p(2), p(1)], [p(2), p(3)]).map((x) => [x.first, x.second]),
    [
      [0.01, null],
      [0.02, 0.02],
      [null, 0.03],
    ],
  );
});
import * as policy from '../src/features/research/editor/policy.ts';
test('templates isolate users, dates and fields', () => {
  assert.equal(typeof policy.templateStore, 'function');
  const rows = new Map(),
    db = { getItem: (k) => rows.get(k), setItem: (k, v) => rows.set(k, v) };
  const mine = policy.templateStore(71, db),
    other = policy.templateStore(72, db);
  const v = { ...defaults(), steps: '40/30/30', add: 'C>O', extra: 'do not save' };
  mine.put(' 测试 ', v);
  const [t] = mine.list();
  assert.equal(t.name, '测试');
  assert.equal(t.policy.steps, v.steps);
  for (const k of ['start', 'end', 'extra']) assert(!(k in t.policy));
  assert.deepEqual(other.list(), []);
  assert.throws(() => mine.put('测试', v));
  assert.throws(() => mine.put('均仓建仓', v));
  assert.throws(() => mine.put(' ', v));
  assert.throws(() => mine.put('bad', { ...v, max: '0' }));
  mine.put('测试', { ...v, max: '9' }, t);
  assert.throws(() => mine.remove(t));
  mine.remove(mine.list()[0]);
  assert.deepEqual(mine.list(), []);
  rows.set([...rows.keys()][0], 'broken');
  assert.throws(() => mine.list());
  assert.throws(() => mine.put('x', v));
  assert.throws(() =>
    policy
      .templateStore(71, {
        getItem: () => null,
        setItem() {
          throw Error();
        },
      })
      .put('x', v),
  );
});
