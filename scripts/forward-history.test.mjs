import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';

const original = { state: 'stopped', snapshots: 1, orders: 5, fills: 2,
  days: ['2026-12-22', '2026-12-23', '2026-12-24'], digest: 'a'.repeat(64) };
for (const [name, rows, status] of [
  ['baseline', [original], 0],
  ['new account', [original, {state:'active'}], 0],
  ['missing day', [{...original, days: original.days.slice(1)}], 1],
  ['changed history', [{...original, digest:'b'.repeat(64)}], 1],
  ['account removed', [], 1],
]) {
  test(name, () => {
    const result = spawnSync(process.execPath, ['deploy/forward-history.mjs'], {
      input: JSON.stringify([original]) + '\n' + JSON.stringify(rows), encoding:'utf8',
    });
    assert.equal(result.status, status, result.stderr);
    if (status) assert.match(result.stderr, /history mismatch/);
  });
}
