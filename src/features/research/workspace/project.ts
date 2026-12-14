import type { BacktestJob, Strategy } from '@/types';
import type { Draft } from '../editor/draftDb';
export type Summary = Pick<Draft, 'draftId' | 'strategyId' | 'updatedAt'> & { title: string };
export function recent(drafts: Summary[], strategies: Strategy[]) {
  const groups = new Map<string, { key: string; drafts: Summary[]; strategy?: Strategy }>();
  for (const row of [...drafts].sort((a, b) => b.updatedAt - a.updatedAt || a.draftId.localeCompare(b.draftId))) {
    const key = row.strategyId ? 's' + row.strategyId : 'd' + row.draftId;
    const group = groups.get(key) ?? { key, drafts: [] as Summary[] };
    group.drafts.push(row);
    groups.set(key, group);
  }
  for (const strategy of [...strategies].sort((a, b) => b.updated_at - a.updated_at || b.id - a.id)) {
    const key = 's' + strategy.id;
    if (!groups.has(key)) groups.set(key, { key, drafts: [], strategy });
  }
  return [...groups.values()].slice(0, 3);
}
export const running = (j: BacktestJob) => ['QUEUED', 'RUNNING', 'CREATED'].includes(j.status);
export function tasks(jobs: BacktestJob[]) {
  return [...jobs]
    .sort((a, b) => Number(running(b)) - Number(running(a)) || b.created_at - a.created_at || b.id - a.id)
    .slice(0, 3);
}
