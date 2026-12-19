import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
test('report distinguishes two annualizations and two win rates',()=>{
 const s=readFileSync('src/pages/BacktestDetail.tsx','utf8')
 for(const term of ['线性年化收益率','复合年化收益率','成交价差胜率','完整持仓周期净胜率','profit_factor','payoff_ratio'])assert.ok(s.includes(term),term)
})
