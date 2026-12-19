import test from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
test('compare only completed reports and show limitations',()=>{
 const page=readFileSync('src/pages/BacktestDetail.tsx','utf8')
 for(const key of ['backtestApi.compare','完全可比','条件可比','不可比','统一预热','expectedChanges','reasons'])assert.ok(page.includes(key),key)
})
test('repreview can only prepare an instruction for the selected pair',()=>{
 const page=readFileSync('src/pages/BacktestDetail.tsx','utf8')
 assert.ok(page.includes('复制统一预热预检指令')&&page.includes('backtest_batch_preview')&&page.includes('remediation'))
 assert.ok(!page.includes('backtest_batch_run'))
})
