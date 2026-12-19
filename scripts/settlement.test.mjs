import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
test('MCP settlement is not inferred from submission',()=>{
 const s=readFileSync('src/pages/BacktestDetail.tsx','utf8')
 assert.ok(!s.includes('已计入任务额度'))
 for(const status of ['refunded','released','pending','consumed','unknown'])assert.ok(s.includes(status))
})
