import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
test('MCP settlement is not inferred from submission',()=>{
 const s=readFileSync('src/pages/BacktestDetail.tsx','utf8')
 assert.ok(!s.includes('已计入任务额度'))
 for(const status of ['refunded','released','pending','consumed','unknown'])assert.ok(s.includes(status))
})
const file=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
test('order list exposes settlement information',()=>{
 const detail=file('pages/BacktestDetail.tsx')
 assert.ok(detail.includes('settlementSummary'))
 assert.ok(detail.includes('filled_qty'))
 assert.ok(file('types/index.ts').includes('settlement?:'))
})
test('cash settlement and old report',async()=>{
 const {settlementSummary}=await import('../src/utils/settlement.ts')
 const row={quantity:1000,filled_qty:900,status:'FILLED',reason:'reduced_cash',settlement:{version:'cash_v1',cash_before:'10000',cash_after:'995',commission:'5',stamp_duty:'0',slippage:'0',budget_before:'10000',budget_after:'995',slots_after:1}}
 assert.equal(settlementSummary({...row,settlement:undefined}),null)
 const s=settlementSummary(row)
 assert.match(s.status,/部分成交/)
 assert.match(s.text,/取消 100 股/)
 assert.match(s.text,/预算 10000 → 995/)
 assert.match(s.text,/佣金 5/)
 assert.match(settlementSummary({...row,status:'REJECTED',reason:'position_limit',filled_qty:0}).text,/持仓上限/)
 assert.match(settlementSummary({...row,status:'REJECTED',reason:'cash_gap',filled_qty:0}).text,/资金不足/)
})
