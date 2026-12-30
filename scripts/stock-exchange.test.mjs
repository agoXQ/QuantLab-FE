import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { readFile } from 'node:fs/promises';

// Like stock-location.test.mjs, exercise both real callers through a fake HTTP transport.
const src = await readFile(new URL('../src/api/market.ts', import.meta.url), 'utf8');
const js = stripTypeScriptTypes(
  src.replace("import { apiClient } from './client';", 'export const apiClient = {};'),
);
const { apiClient, marketApi } = await import('data:text/javascript,' + encodeURIComponent(js));
const { signal } = new AbortController();
const sh = { stock_code: '600232', exchange: 'SSE' };
const sz = { stock_code: '002493', exchange: 'SZSE' };
const bj = { stock_code: '920001', exchange: 'BSE' };
const first = { page: 1, page_size: 1, keyword: '002', exchange: 'SZSE' };
const anchor = { anchor_code: '002493', step: 0, page_size: 1, keyword: '002', exchange: 'SZSE' };
const found = { status: 'found', anchor_position: 1, position: 1 };
const empty = { page: 1, page_size: 1, items: [], total: 0 };
const one = { ...empty, items: [sz], total: 1 };
const request = async (params, response) => {
  const calls = [];
  apiClient.get = async (path, options) => {
    calls.push([path, options.params, options.signal]);
    return { data: response };
  };
  try {
    const call = 'page' in params ? marketApi.securitiesPage : marketApi.locateSecurity;
    return await call(params, signal);
  } finally {
    const expected = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
    assert.deepEqual(calls, [['/markets/securities', expected, signal]]);
  }
};

test('3.3 restricted page rejects old gateway, wrong exchange and mixed pages', async () => {
  for (const data of [
    empty,
    one,
    { ...one, applied_exchange: 'SSE' },
    { ...one, applied_exchange: 'SZSE', items: [sh] },
  ]) {
    await assert.rejects(request(first, data), /分页/);
  }
  await assert.rejects(
    request(
      { ...first, page_size: 2 },
      {
        page: 1,
        page_size: 2,
        items: [sz, sh],
        total: 2,
        applied_exchange: 'SZSE',
      },
    ),
    /分页/,
  );
  assert.deepEqual(await request(first, { ...empty, applied_exchange: 'SZSE' }), {
    ...empty,
    applied_exchange: 'SZSE',
  });
});

test('3.3 restricted location checks the scope even for missing or boundary results', async () => {
  const located = { ...one, location: found, applied_exchange: 'SZSE' };
  const missing = { ...empty, location: { status: 'missing', anchor_position: 0, position: 0 } };
  for (const data of [
    missing,
    { ...one, location: found },
    { ...located, applied_exchange: 'BSE' },
    { ...located, items: [{ ...sz, exchange: 'SSE' }] },
  ]) {
    await assert.rejects(request(anchor, data), /定位/);
  }
  assert.equal((await request(anchor, { ...missing, applied_exchange: 'SZSE' })).total, 0);
  const boundary = { ...located, location: { ...found, status: 'boundary' } };
  assert.equal(await request({ ...anchor, step: 1 }, boundary), boundary);
  await assert.rejects(request({ ...anchor, step: -1 }, { ...boundary, applied_exchange: 'BSE' }), /定位/);
});

test('3.3 all exchanges, leading zeros and literal keywords survive page and location calls', async () => {
  for (const item of [sh, sz, bj]) {
    const data = { ...one, items: [item], applied_exchange: item.exchange };
    const params = { exchange: item.exchange, keyword: '0%_银行', page_size: 1 };
    assert.equal(await request({ ...params, page: 1 }, data), data);
    const located = { ...data, location: found };
    assert.equal(await request({ ...params, anchor_code: item.stock_code, step: 0 }, located), located);
  }
});

test('3.3 unrestricted callers omit exchange and reject a narrowed response', async () => {
  const params = { ...first, exchange: undefined };
  const locate = { ...anchor, exchange: undefined };
  assert.equal(await request(params, one), one);
  assert.equal((await request(locate, { ...one, location: found })).total, 1);
  await assert.rejects(request(params, { ...one, applied_exchange: 'SZSE' }), /分页/);
  await assert.rejects(request(locate, { ...one, location: found, applied_exchange: 'SZSE' }), /定位/);
});
