import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripTypeScriptTypes } from 'node:module';
import { readFile } from 'node:fs/promises';

// Exercise the real client functions, replacing only the HTTP transport.
const src = await readFile(new URL('../src/api/market.ts', import.meta.url), 'utf8');
const js = stripTypeScriptTypes(
  src.replace("import { apiClient } from './client';", 'export const apiClient = {};'),
);
const { apiClient, marketApi } = await import('data:text/javascript,' + encodeURIComponent(js));

test('detail queries forward cancellation when switching stocks', async () => {
  const { signal } = new AbortController();
  apiClient.get = async (_, options) => {
    assert.equal(options?.signal, signal);
    return { data: {} };
  };
  await marketApi.getSecurity('000012', signal);
  await marketApi.getBars({ stock_code: '000012' }, signal);
});

test('location accepts one consistent page, rejects legacy and inconsistent results', async () => {
  const params = { anchor_code: '000012', step: 1, page_size: 12 };
  const result = {
    page: 2,
    page_size: 12,
    total: 24,
    items: Array.from({ length: 12 }, (_, i) => ({ stock_code: String(i + 13).padStart(6, '0') })),
    location: { status: 'found', anchor_position: 12, position: 13 },
  };
  const { signal } = new AbortController();
  const read = (data) => {
    apiClient.get = async (_, options) => {
      assert.deepEqual(options, { params, signal });
      return { data };
    };
    return marketApi.locateSecurity(params, signal);
  };
  assert.deepEqual(await read(result), result);
  for (const patch of [
    { page: 1 },
    { total: 13 },
    { page_size: 10 },
    { location: undefined },
    { items: [] },
    { items: [...result.items.slice(0, -1), result.items[0]] },
    { location: { ...result.location, position: 14 } },
    { location: { ...result.location, status: 'boundary' } },
  ])
    await assert.rejects(read({ ...result, ...patch }), /定位/);
});
