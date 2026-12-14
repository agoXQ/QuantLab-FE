import type { ReplayMigration } from '@/types';

const statusLabels: Record<string, string> = {
  pending: '待重算', created: '待重算', queued: '重算排队中', running: '重算中',
  succeeded: '通达信重算已完成', blocked: '无法重算', failed: '重算失败', cancelled: '已取消',
};

const reasons: Record<string, string> = {
  missing_original_input: '原回测缺少可验证的执行输入。',
  snapshot_unverifiable: '没有原回测的固定行情与交易日快照。',
  snapshot_unavailable: '原日线、账户或指标库快照缺失或不可读取。',
  execution_failed: '重算执行失败，请查看重算任务详情。',
  invalid_formula: '原表达式未通过通达信日线校验。',
  dependency_unavailable: '原引用指标不可读取。',
  permission_denied: '原账户快照或引用数据的权限已失效。',
  cancelled: '原回测已取消。',
};

export function replayLabel(replay: ReplayMigration): string {
  return statusLabels[replay.status] ?? '历史回测迁移';
}

export function replayReason(replay: ReplayMigration): string | undefined {
  return replay.reason ? reasons[replay.reason] ?? '原回测输入未通过重算检查。' : undefined;
}

export function replayIsActive(replay?: ReplayMigration): boolean {
  return replay != null && ['created', 'queued', 'running'].includes(replay.status);
}
