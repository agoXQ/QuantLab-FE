import assert from 'node:assert/strict';
import test from 'node:test';
import { queryDisplay } from '../src/utils/queryDisplay.ts';

for (const [name, fetchStatus, isPending, isError, empty, rows] of [
  ['first request', 'fetching', true, false, 'loading', 'refreshing'],
  ['refresh', 'fetching', false, false, 'loading', 'refreshing'],
  ['retry', 'fetching', false, true, 'loading', 'refreshing'],
  ['offline', 'paused', false, false, 'paused', 'paused-refresh'],
  ['failure', 'idle', false, true, 'failed', 'stale'],
  ['success', 'idle', false, false, 'ready', 'ready'],
]) {
  test(name, () => {
    const status = { fetchStatus, isPending, isError };
    assert.equal(queryDisplay(status, false), empty);
    assert.equal(queryDisplay(status, true), rows);
  });
}
