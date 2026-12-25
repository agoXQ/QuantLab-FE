import DeleteMenu from '@/features/research/DeleteMenu';
import { failureText, jobPercent, phaseText, previewLink, quotaText } from '@/utils/jobDiagnostic';
import { queueText } from '@/utils/queueText';
import { Alert, Button, Empty, Skeleton, Tag } from 'antd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, Link } from 'react-router-dom';
import { backtestApi } from '@/api/backtest';
import { apiClient } from '@/api/client';
import { research } from '@/api/researchHub';
import { useTokenStore } from '@/store/auth';
import { QUANTLAB_PROFILE, resolveFormulaProfile } from '@/dsl/profile';
import { replayIsActive, replayLabel, replayReason } from '@/utils/replayMigration';
import { differences, mergeRuns } from '@/features/research/hub';
import { Metrics } from '@/features/research/Metrics';
import WorkbenchCurve from '@/features/research/editor/WorkbenchCurve';
import type { Target } from '@/features/research/RunDialog';
import type { PerformanceReport } from '@/types';
const labels: Record<string, string> = {
  COMPLETED: '已完成',
  FAILED: '失败',
  CANCELLED: '已取消',
  RUNNING: '运行中',
  QUEUED: '排队中',
  CREATED: '已创建',
};
const active = (s: string) => ['CREATED', 'RUNNING', 'QUEUED'].includes(s);
function Comparison({ ids }: { ids: number[] }) {
  const uid = useTokenStore((s) => s.userId);
  const query = useQuery({
    queryKey: ['compare', uid, ...ids],
    retry: false,
    queryFn: () =>
      Promise.all(
        ids.map(async (id) => {
          const [{ job, config }, { data }] = await Promise.all([
            backtestApi.get(id),
            apiClient.get<{ has_report?: boolean; report?: PerformanceReport }>(
              '/backtests/' + id + '/report',
            ),
          ]);
          if (
            job?.id !== id ||
            job.status !== 'COMPLETED' ||
            data.has_report === false ||
            !data.report ||
            data.report.job_id !== id
          )
            throw Error('报告不可用');
          return { params: { ...job, ...config }, report: data.report };
        }),
      ),
  });
  if (query.isError)
    return (
      <Alert
        type="error"
        title="无法读取已完成的回测报告"
        action={<Button onClick={() => query.refetch()}>重试</Button>}
      />
    );
  if (!query.data) return <Skeleton active />;
  const [a, b] = query.data,
    diff = differences(a.params, b.params);
  const usable = (report: PerformanceReport) =>
    report.equity_curve?.some((p) => p.trade_date && Number.isFinite(p.return_rate));
  const rows = query.data.map(({ params: p, report: r }) => [
    p.start_date + ' 至 ' + p.end_date,
    p.benchmark,
    p.initial_capital,
    p.commission_rate,
    p.slippage_rate,
    p.tax_rate,
    Number.isFinite(r.total_return) ? (r.total_return * 100).toFixed(2) + '%' : '—',
    Number.isFinite(r.max_drawdown) ? (-Math.abs(r.max_drawdown) * 100).toFixed(2) + '%' : '—',
    r.sharpe_ratio?.toFixed(2) ?? '—',
  ]);
  return (
    <div className="box">
      {diff.length ? (
        <Alert type="warning" title={'参数不同或缺失（' + diff.join('、') + '），仅并列展示'} />
      ) : usable(a.report) && usable(b.report) ? (
        <WorkbenchCurve first={a.report} second={b.report} />
      ) : (
        <Alert title="净值曲线不完整" />
      )}
      <table className="compare">
        <thead>
          <tr>
            <th>任务</th>
            {ids.map((id) => (
              <th key={id}>
                <Link to={'/backtests/' + id}>#{id}</Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows[0].map((value, i) => (
            <tr key={i}>
              <th>
                {
                  [
                    '区间',
                    '基准',
                    '初始资金',
                    '佣金率',
                    '滑点率',
                    '税率',
                    '累计收益',
                    '最大回撤',
                    '夏普比率',
                  ][i]
                }
              </th>
              <td>{value ?? '—'}</td>
              <td>{rows[1][i] ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export default function Backtests({ compare, open }: { compare: boolean; open: (t: Target) => void }) {
  const uid = useTokenStore((s) => s.userId),
    qc = useQueryClient(),
    [p, set] = useSearchParams(),
    cursor = p.get('cursor') || '';
  const ids = [
    ...new Set(
      (p.get('ids') || '')
        .split(',')
        .map(Number)
        .filter((id) => id > 0 && Number.isSafeInteger(id)),
    ),
  ].slice(0, 2);
  const key = ['backtests', 'hub', uid, cursor];
  const query = useQuery({
    queryKey: key,
    retry: false,
    queryFn: async () => {
      const data = await research.runs(cursor);
      return { ...data, items: mergeRuns(qc.getQueryData<typeof data>(key)?.items || [], data.items || []) };
    },
    refetchInterval: (q) =>
      q.state.data?.items.some((j) => active(j.status) || replayIsActive(j.replay_migration)) ? 3000 : false,
  });
  const mutation = useMutation({
    mutationFn: async ({ id, cancel }: { id: number; cancel: boolean }) => {
      if (cancel) await backtestApi.cancel(id);
      else await backtestApi.retry(id);
    },
    onSuccess: () => qc.resetQueries({ queryKey: ['backtests'] }),
  });
  const data = query.data;
  function select(next: number[]) {
    set(
      (prev) => {
        prev.set('ids', next.join(','));
        return prev;
      },
      { replace: true },
    );
  }
  async function refreshRuns(id: number, deleted: boolean) {
    const queryKey = ['backtests', 'hub', uid];
    await qc.cancelQueries({ queryKey });
    await qc.invalidateQueries({ queryKey, refetchType: 'none' });
    const result = await query.refetch();
    if (!deleted) return;
    const next = new URLSearchParams(p);
    const remaining = ids.filter((value) => value !== id);
    if (remaining.length) next.set('ids', remaining.join(','));
    else next.delete('ids');
    if (result.isSuccess && !result.data.items.length) next.delete('cursor');
    set(next, { replace: true });
  }
  function go(next: string) {
    set((prev) => {
      prev.set('cursor', next);
      return prev;
    });
  }
  return (
    <>
      <div className="toolbar">
        选择两条已完成的回测{' '}
        {ids.map((id) => (
          <Button key={id} onClick={() => select(ids.filter((i) => i !== id))}>
            #{id} ×
          </Button>
        ))}
        {!compare && (
          <Button
            type="primary"
            disabled={ids.length !== 2}
            onClick={() =>
              set((prev) => {
                prev.set('tab', 'compare');
                prev.delete('cursor');
                return prev;
              })
            }
          >
            对比 ({ids.length}/2)
          </Button>
        )}
      </div>
      {compare && ids.length === 2 && <Comparison ids={ids} />}
      {mutation.error && <Alert type="error" title={mutation.error.message} />}
      {query.isError ? (
        <Alert
          type="error"
          title="回测记录加载失败"
          action={<Button onClick={() => query.refetch()}>重试</Button>}
        />
      ) : !data ? (
        <Skeleton active />
      ) : !data.items.length ? (
        <Empty description="暂无回测记录" />
      ) : (
        data.items.map((j) => {
          const s = data.summaries?.find((x) => x.job_id === j.id && x.version_id === j.version_id),
            l = data.labels?.[j.version_id],
            title = l?.title || j.name || '策略 #' + j.strategy_id;
          const historic = resolveFormulaProfile(j.formula_profile) === QUANTLAB_PROFILE,
            selected = ids.includes(j.id);
          return (
            <article key={j.id} className="entry">
              <div>
                <h3>
                  {title} <Tag>{labels[j.status] || j.status}</Tag>
                </h3>
                <small>
                  #{j.id} · {l?.version_no || '版本 #' + j.version_id} · {j.start_date} 至 {j.end_date}
                </small>
                {j.mcp_charged && <div>{quotaText(j)}</div>}
                {j.status === 'FAILED' && <div>{failureText(j)}</div>}
                {j.replay_migration && (
                  <div>
                    {replayLabel(j.replay_migration)} {replayReason(j.replay_migration)}
                    {j.replay_migration.target_job_id && (
                      <Link to={'/backtests/' + j.replay_migration.target_job_id}>重算结果</Link>
                    )}
                  </div>
                )}
              </div>
              <div>
                {s?.has_report ? <Metrics s={s} /> : active(j.status) ? jobPercent(j) + '% · ' + (j.scheduling ? queueText(j) : phaseText(j)) : '暂无报告'}
              </div>
              <div className="flow">
                {j.status === 'FAILED' && j.requires_new_preview && !!j.strategy_id && !!j.version_id && <Button href={previewLink(j)}>重新预检</Button>}
                {!historic && (active(j.status) || (!j.mcp_charged && !j.requires_new_preview && j.retryable !== false && ['FAILED', 'CANCELLED'].includes(j.status))) && (
                  <Button
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ id: j.id, cancel: active(j.status) })}
                  >
                    {active(j.status) ? '取消' : '重试'}
                  </Button>
                )}
                {!historic && !active(j.status) && (
                  <Button
                    onClick={() => open({ id: j.strategy_id, version: j.version_id, title, job: j.id })}
                  >
                    重跑
                  </Button>
                )}
                <Button
                  aria-pressed={selected}
                  disabled={!selected && (ids.length >= 2 || j.status !== 'COMPLETED' || !s?.has_report)}
                  onClick={() => select(selected ? ids.filter((id) => id !== j.id) : [...ids, j.id])}
                >
                  {selected ? '已选择' : '选择对比'}
                </Button>
                <Button href={'/backtests/' + j.id}>详情</Button>
                <DeleteMenu
                  id={j.id}
                  name={title}
                  label="删除记录"
                  impact={j.start_date + ' 至 ' + j.end_date + '。仅从回测列表移除，保留策略、报告和实验引用。'}
                  disabledReason={
                    active(j.status) ? '请先取消任务' :
                    !['COMPLETED', 'FAILED', 'CANCELLED'].includes(j.status) ? '状态未知' :
                    j.replay_migration && !['succeeded', 'blocked', 'failed', 'cancelled'].includes(j.replay_migration.status)
                      ? '重算未结束或状态未知' : undefined
                  }
                  remove={() => research.hideRun(j.id)}
                  refresh={(deleted) => refreshRuns(j.id, deleted)}
                />
              </div>
            </article>
          );
        })
      )}
      {(cursor || data?.next_cursor) && (
        <div className="pager">
          <Button disabled={!cursor} onClick={() => go('')}>
            首页
          </Button>
          <Button disabled={!data?.next_cursor} onClick={() => go(data!.next_cursor!)}>
            下一页
          </Button>
        </div>
      )}
    </>
  );
}
