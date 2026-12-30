import type { BacktestJob } from '@/types'

const names: Record<string, string> = {
  INPUT_SNAPSHOT_CHANGED: '输入版本已变化', INPUT_SNAPSHOT_UNAVAILABLE: '原版本不可用',
  INPUT_INTEGRITY_FAILED: '输入完整性检查失败', DATABASE_UNAVAILABLE: '数据库不可用',
  MARKET_DATA_READ_FAILED: '行情读取失败', RESULT_PERSIST_FAILED: '报告保存失败',
  FORMULA_RUNTIME_ERROR: '公式执行失败', WORKER_LEASE_EXPIRED: '执行节点超时',
}
export function quotaText(job: BacktestJob) {
  const states: Record<string,string> = {held:'已预占',pending:'待核对',released:'已释放',refunded:'已返还',consumed:'已扣除'}
  return 'MCP 任务额度' + (states[job.quota_status ?? ''] ?? '状态未知')
}
export function phaseText(job: BacktestJob) {
  const seconds = Math.floor(Math.max(0, job.stage_elapsed_ms ?? 0) / 1000)
  return [steps[job.stage ?? ''] ?? '执行中', seconds + ' 秒', job.stage === 'QUEUED' && seconds > 300 && '派发延迟'].filter(Boolean).join(' · ')
}
export function previewLink(job: BacktestJob) {
  return '/strategies/' + job.strategy_id + '/backtest?version_id=' + job.version_id
}
const steps: Record<string, string> = {
  QUEUED: '排队中',
  PRE_RUN_VERIFICATION: '执行前校验', POST_RUN_VERIFICATION: '执行后校验',
  LOADING_DATA: '加载行情', MATCHING: '撮合', COMPUTING: '计算', PERSISTING: '保存报告',
}
export function jobPercent(job: BacktestJob) {
  return job.status === 'COMPLETED' ? 100 : Math.min(99, Math.max(0, Math.round((job.progress ?? 0) * 1000) / 10))
}
export function isDelistedHolding(job: BacktestJob) {
  return job.status === 'FAILED' && (job.error_code === 'DELISTED_HOLDING' || job.error_message === 'DELISTED_HOLDING')
}
export function failureText(job: BacktestJob) {
  if (isDelistedHolding(job)) return '持仓证券已退市，回测已停止。请调整股票池或回测区间后重新预检。'
  if (job.status === "CANCELLED") return "已取消"
  const fields: Record<string,string> = {market_block:'行情块',input_proof:'输入摘要',coverage_digest:'覆盖摘要'}
  const changes = (job.differences ?? []).map(d => fields[d.field] && `${fields[d.field]} ${d.start} 至 ${d.end}（${d.count} 项）`)
  const action = job.error_code === 'FORMULA_RUNTIME_ERROR' ? '请修正公式后重新预检'
    : job.requires_new_preview ? '请重新预检' : job.retryable ? '确认原版本可用后重试' : '请联系支持'
  return [steps[job.stage ?? ''] || '阶段未知', names[job.error_code ?? ''] || '执行失败',
    ...changes, action, job.diagnostic_id && '诊断号 ' + job.diagnostic_id].filter(Boolean).join(' · ')
}
