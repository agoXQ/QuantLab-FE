import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
test('both pages show scheduling',()=>{
 for(const p of ['BacktestDetail','Backtests'])assert.ok(readFileSync('src/pages/'+p+'.tsx','utf8').includes('queueText('),p)
})
import {queueText} from '../src/utils/queueText.ts'
test('delay is explicit and unknown estimate is not zero',()=>{
 const j={scheduling:{stage:'QUEUED',delayed:true,queue_position:2,queued_ms:301456}}
 assert.match(queueText(j),/派发延迟.*第 2 位.*等待 301 秒.*暂无估算/)
})
