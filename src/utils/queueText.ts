import type { BacktestJob } from '@/types'

export function queueText(job: BacktestJob) {
  const s = job.scheduling
  if (!s) return '暂无排队信息'
  const phase: Record<string,string> = {
    QUEUED:'排队中', RUNNING:'执行中', COMPUTING:'计算中', MATCHING:'撮合中',
    LOADING_DATA:'读取行情', PRE_RUN_VERIFICATION:'执行前校验', POST_RUN_VERIFICATION:'执行后校验', PERSISTING:'保存报告',
  }
  return [s.delayed && '派发延迟', s.queue_position && '排队第 '+s.queue_position+' 位',
    '等待 '+Math.floor((s.queued_ms ?? 0)/1000)+' 秒',
    (phase[s.stage] ?? '处理中')+' '+Math.floor((s.stage_elapsed_ms ?? 0)/1000)+' 秒',
    s.estimated_finish_at ? '预计完成 '+new Date(s.estimated_finish_at).toLocaleString() : '暂无估算',
  ].filter(Boolean).join(' · ')
}
