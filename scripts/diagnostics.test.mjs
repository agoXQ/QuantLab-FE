import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
for(const page of ['Backtests','BacktestDetail']){
 test(page+' uses shared failure and progress presentation',()=>{
 const s=readFileSync('src/pages/'+page+'.tsx','utf8')
 assert.ok(s.includes('failureText(')&&s.includes('jobPercent('))
 assert.ok(!s.includes('.error_message'))
 })
}
import {failureText,jobPercent} from '../src/utils/jobDiagnostic.ts'
test('post verification is not completed',()=>{
 const j={status:'FAILED',progress:1,stage:'POST_RUN_VERIFICATION',retryable:true,diagnostic_id:'d1',error_message:'secret'}
 assert.equal(jobPercent(j),99)
 assert.match(failureText(j),/执行后校验.*重试.*d1/)
 assert.doesNotMatch(failureText(j),/secret/)
 assert.equal(jobPercent({status:'COMPLETED'}),100)
})
test('cancellation has no failure guidance',()=>{
 assert.equal(failureText({status:'CANCELLED',retryable:true}),'已取消')
})
test('includes changed input interval',()=>{
 assert.match(failureText({status:'FAILED',differences:[{field:'market_block',start:'2025-01-02',end:'2025-01-04',count:1}]}),/行情块.*2025-01-02.*2025-01-04/)
})
test('formula failures require a correction before preview',()=>{
 assert.match(failureText({status:'FAILED',error_code:'FORMULA_RUNTIME_ERROR',requires_new_preview:true}),/修正公式.*重新预检/)
})
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('diagnostics and settlement compose into one quota field', t => {
  const dir = mkdtempSync(join(tmpdir(), 'quota-merge-'))
  t.after(() => rmSync(dir, { recursive:true, force:true }))
  const original = 'export interface BacktestJob {\n  mcp_charged?: boolean;\n  replay_migration?: ReplayMigration;\n'
  const settlement = original.replace('  replay_migration', '  quota_status?: string;\n  replay_migration')
  const types = readFileSync('src/types/index.ts','utf8')
  const fragment = types.slice(types.indexOf('export interface BacktestJob {'), types.indexOf('  replay_migration?: ReplayMigration;') + '  replay_migration?: ReplayMigration;\n'.length)
  const files = [fragment, original, settlement].map((source,i) => {
    const path = join(dir, i+'.ts')
    writeFileSync(path,source)
    return path
  })
  const merged = execFileSync('git',['merge-file','-p',...files],{encoding:'utf8'})
  assert.equal(merged.match(/quota_status\?/g)?.length,1)
})
test('delisting has one safe message in the list and detail',()=>{
 for(const fields of [{error_code:'DELISTED_HOLDING'},{error_message:'DELISTED_HOLDING'}]){
   assert.match(failureText({status:'FAILED',retryable:true,...fields}),/持仓证券已退市，回测已停止。请调整股票池或回测区间后重新预检。/)
 }
})
