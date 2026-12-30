import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLocalChange,
  readFormulas,
  entry,
  draftKey,
  legacyKey,
  seedFormulas,
} from '../src/store/formula.ts';

const seed = seedFormulas[0];
const mine = { ...seed, id: 'f-1', expression: 'C>10' };
const other = { ...mine, id: 'f-2', custom: ['keep'] };
const wrap = (rows) => JSON.stringify({ version: 0, state: { extra: 9, formulas: rows }, other: true });
function storage(rows = [mine, other]) {
  const values = new Map([
    [legacyKey, wrap(rows)],
    [draftKey(7), JSON.stringify([mine])],
  ]);
  return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
}
const removal = (row) => ({ remove: row, snapshot: JSON.stringify(row) });
test('1.1 original examples, modified examples and equal entries stay distinct', () => {
  const s = storage([...seedFormulas, { ...seed, id: 'seed-price-volume', expression: 'C>2' }, mine]);
  const raw = s.getItem(legacyKey);
  const { rows } = readFormulas(s, 7);
  assert.equal(rows.length, 3);
  assert.equal(new Set([...rows, entry(mine, 'cloud', 7)].map((x) => x.key)).size, 4);
  assert.equal(s.getItem(legacyKey), raw);
  assert.equal(readFormulas(s, 8).rows.length, 2);
  assert.equal(readFormulas(storage([]), 8).rows.length, 0);
});
test('1.2 corrupt or inaccessible keys never cause initialization', () => {
  const s = storage();
  for (const value of ['bad', 'null', JSON.stringify({ version: 9, state: { formulas: [] } })]) {
    s.setItem(legacyKey, value);
    const result = readFormulas(s, 7);
    assert.deepEqual(result.errors, ['本机共享']);
    assert.equal(result.rows.length, 1);
    assert.throws(() => applyLocalChange(s, 7, removal(entry(mine, 'shared', 7))));
    assert.equal(s.getItem(legacyKey), value);
  }
  const denied = readFormulas(
    {
      getItem: () => {
        throw Error('blocked');
      },
    },
    7,
  );
  assert.equal(denied.errors.length, 2);
});
test('3.1 stale, ambiguous, cancelled or unsafe deletion cannot write', () => {
  for (const rows of [[mine, mine], [{ ...mine, name: 'changed' }], [], [seed]]) {
    const s = storage(rows);
    const change = removal(entry(rows[0] === seed ? seed : mine, 'shared', 7));
    assert.throws(() => applyLocalChange(s, 7, change));
    assert.equal(s.getItem(legacyKey), wrap(rows));
  }
  const s = storage();
  const change = removal(entry(mine, 'shared', 7));
  assert.throws(
    () =>
      applyLocalChange(
        {
          ...s,
          setItem: () => {
            throw Error('full');
          },
        },
        7,
        change,
      ),
    /full/,
  );
  let n = 0;
  assert.throws(
    () => applyLocalChange({ ...s, getItem: (k) => (++n === 1 ? s.getItem(k) : wrap([other])) }, 7, change),
    /变化/,
  );
  assert.equal(s.getItem(legacyKey), wrap([mine, other]));
  assert.throws(() => applyLocalChange(s, 7, removal(entry(mine, 'cloud', 7))));
  assert.throws(() => applyLocalChange(s, 7, removal(entry(mine, 'draft', 8))));
});
test('3.2 only remove the requested ID, keep newer siblings and unknown fields', () => {
  const s = storage();
  const change = removal(entry(mine, 'shared', 7));
  const edit = { ...other, expression: 'C>90' };
  s.setItem(legacyKey, wrap([edit, mine]));
  applyLocalChange(s, 7, change);
  assert.equal(s.getItem(legacyKey), wrap([edit]));
  assert.equal(s.getItem(draftKey(7)), JSON.stringify([mine]));
  assert.throws(() => applyLocalChange(s, 7, change));
  applyLocalChange(s, 7, removal(entry(mine, 'draft', 7)));
  assert.equal(s.getItem(draftKey(7)), '[]');
  assert.equal(s.getItem(legacyKey), wrap([edit]));
});
