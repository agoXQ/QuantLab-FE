import { useState } from 'react';
import { Alert, App, Button, Modal, Skeleton } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { backtestApi } from '@/api/backtest';
import { strategyApi } from '@/api/strategy';
import { useTokenStore } from '@/store/auth';
import BacktestDialog, { policyPage } from './editor/BacktestDialog';
import { init, steps } from './editor/studio';
import { defaults, encode, Invalid, restore, type Settings } from './editor/policy';
import './editor/workbench.css';
import './editor/studio.css';
export type Target = { id: number; version: number; title: string; job?: number };
export default function RunDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const uid = useTokenStore((s) => s.userId)!,
    nav = useNavigate(),
    qc = useQueryClient(),
    { message } = App.useApp();
  const [settings, set] = useState<Settings>(),
    [page, turn] = useState(0);
  const query = useQuery({
    queryKey: ['run-source', uid, target.version, target.job],
    retry: false,
    queryFn: async () => {
      const [v, prev] = await Promise.all([
        strategyApi.getVersion(target.version),
        target.job ? backtestApi.get(target.job) : undefined,
      ]);
      if (
        !v ||
        v.can_execute_strategy === false ||
        v.strategy_id !== target.id ||
        v.id !== target.version ||
        (prev && (prev.job.version_id !== v.id || !prev.config))
      )
        throw Error('无法恢复该版本或原始参数');
      const rules = Object.fromEntries(
        steps.map(({ field }) => [field, String(v[field as keyof typeof v] || '')]),
      );
      const studio = v.trading_plan ? init(rules, v.trading_plan) : undefined;
      let value = defaults();
      if (prev) {
        const dates = { start_date: prev.job.start_date, end_date: prev.job.end_date };
        const saved = restore({ ...prev.config, ...dates });
        if (!studio && prev.config.decision_policy && !saved)
          throw Error('旧版配置无法完整恢复，请从策略重新发起');
        value = saved || {
          ...value,
          start: dates.start_date,
          end: dates.end_date,
          mode: prev.config.execution_mode || '',
          period: prev.config.rebalance_period || value.period,
        };
      }
      return {
        value,
        studio,
        rules,
        legacy: prev && !studio && !prev.config.decision_policy ? prev.config : null,
      };
    },
  });
  const data = query.data;
  const run = useMutation({
    mutationFn: async () => {
      if (!data) throw Error('请先加载策略');
      const x = settings || data.value;
      try {
        const { start_date, end_date, ...policy } = encode(
          data.studio ? { ...defaults(), start: x.start, end: x.end } : x,
        );
        return await backtestApi.create({
          strategy_id: target.id,
          version_id: target.version,
          start_date,
          end_date,
          ...(data.studio
            ? { require_plan_version: 2 }
            : data.legacy &&
                (!settings ||
                  Object.keys(x).every(
                    (k) =>
                      k === 'start' ||
                      k === 'end' ||
                      x[k as keyof Settings] === data.value[k as keyof Settings],
                  ))
              ? {
                  execution_mode: data.legacy.execution_mode === 'rebalance' ? 'rebalance' : 'trading',
                  rebalance_period: policy.rebalance_period,
                }
              : policy),
        });
      } catch (e) {
        if (e instanceof Invalid) turn(policyPage(e.field));
        throw e;
      }
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ['backtests'] });
      qc.invalidateQueries({ queryKey: ['research-assets'] });
      qc.invalidateQueries({ queryKey: ['strategy-backtests', target.id, uid] });
      onClose();
      nav('/backtests/' + id);
    },
  });
  if (!data)
    return (
      <Modal open title={target.title} footer={null} onCancel={onClose}>
        {query.error ? (
          <Alert
            type="error"
            title={query.error.message}
            action={<Button onClick={() => query.refetch()}>重试</Button>}
          />
        ) : (
          <Skeleton active />
        )}
      </Modal>
    );
  return (
    <BacktestDialog
      locked
      uid={uid}
      studio={data.studio}
      importTemplate={() => message.info('此版本的交易规则已锁定，请在策略编辑器中导入模板并保存新版')}
      title={target.title}
      value={settings || data.value}
      onChange={set}
      rules={data.rules}
      page={page}
      setPage={turn}
      busy={run.isPending}
      error={run.error?.message || ''}
      onRun={() => run.mutate()}
      onClose={onClose}
    />
  );
}
