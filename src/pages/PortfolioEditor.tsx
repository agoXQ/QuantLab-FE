import { useRef, useState } from 'react';
import { App, Alert, Button, Input, InputNumber, Select, Skeleton } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { portfolioApi } from '@/api/portfolio';
import { strategyApi } from '@/api/strategy';
import { research, type Plan, type Member } from '@/api/researchHub';
import { useTokenStore } from '@/store/auth';
import { equalWeights, uniqueKey, versionLabel } from '@/features/research/hub';
import '@/features/research/hub.css';
const stages = ['策略选择', '资金分配', '组合调仓', '组合风控'];
const cycles = [
  ['none', '不主动调整'],
  ['monthly', '每月再平衡'],
  ['quarterly', '每季度再平衡'],
  ['deviation_5', '偏离目标 5 个百分点时调整'],
];
export default function PortfolioEditor() {
  const uid = useTokenStore((s) => s.userId),
    { id } = useParams(),
    [params] = useSearchParams();
  const source = Number(id || params.get('copy')),
    copy = !id && !!source;
  const query = useQuery({
    queryKey: ['plan-editor', uid, source, copy, params.get('version')],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<Plan> => {
      if (!source)
        return {
          portfolio_id: 0,
          version: 0,
          name: '',
          members: [],
          rebalance: 'monthly',
          drawdown_units: 120000,
        };
      const p = await portfolioApi.get(source);
      if (!copy && p.owner_id !== uid) throw Error('只有组合创建者可以编辑');
      const v = copy ? Number(params.get('version')) : p.draft_version || p.current_version || 0;
      const snap = v ? await research.version(source, v) : null;
      return {
        portfolio_id: copy ? 0 : source,
        version: copy ? 0 : v,
        name: (snap?.name || p.name) + (copy ? ' · 副本' : ''),
        rebalance: snap?.rebalance || 'monthly',
        drawdown_units: snap?.drawdown_units || 120000,
        members: (snap?.members || p.items || []).map((m) => ({
          strategy_id: m.strategy_id,
          version_id: m.version_id || 0,
          weight_units: m.weight_units ?? Math.round(('weight' in m ? Number(m.weight) : 0) * 10000),
        })),
      };
    },
  });
  if (query.isError)
    return (
      <Alert
        type="error"
        title="无法读取该组合，请检查版本或访问权限"
        action={<Button onClick={() => query.refetch()}>重试</Button>}
      />
    );
  return query.data ? (
    <PlanEditor key={uid + ':' + source + ':' + copy} initial={query.data} />
  ) : (
    <Skeleton active />
  );
}
function MemberRow({
  member,
  update,
  remove,
  allocate,
}: {
  member: Member;
  update: (m: Member) => void;
  remove: () => void;
  allocate: boolean;
}) {
  const uid = useTokenStore((s) => s.userId);
  const info = useQuery({
    queryKey: ['member', uid, member.strategy_id],
    queryFn: () =>
      Promise.all([strategyApi.get(member.strategy_id), strategyApi.listVersions(member.strategy_id)]),
  });
  return (
    <div className="member">
      <b>{info.data?.[0].title || '策略 #' + member.strategy_id}</b>
      <Select
        aria-label="子策略版本"
        placeholder="需绑定版本"
        value={member.version_id || undefined}
        loading={info.isLoading}
        onChange={(version_id) => update({ ...member, version_id })}
        options={info.data?.[1].map((v) => ({ value: v.id, label: versionLabel(v.version_no, v.id) }))}
      />
      {allocate ? (
        <InputNumber
          aria-label="资金权重百分比"
          suffix="%"
          value={member.weight_units / 10000}
          precision={4}
          min={0}
          max={100}
          onChange={(v) => update({ ...member, weight_units: Math.round(Number(v) * 10000) })}
        />
      ) : (
        <span>{member.weight_units / 10000}%</span>
      )}
      <Button danger onClick={remove}>
        移除
      </Button>
      {info.isError && <span>版本不可用</span>}
    </div>
  );
}
function PlanEditor({ initial }: { initial: Plan }) {
  const [plan, setPlan] = useState(initial),
    [step, go] = useState(0),
    [q, search] = useState(''),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(false);
  const uid = useTokenStore((s) => s.userId),
    { message } = App.useApp(),
    nav = useNavigate(),
    qc = useQueryClient();
  const [request, reset] = useState(() => uniqueKey());
  const pickerOpen = useRef(false);
  const choices = useQuery({
    queryKey: ['member-options', uid, q],
    enabled: step === 0,
    retry: false,
    queryFn: async () => {
      const pages = (
        await Promise.all(
          ['mine', 'square'].map(async (scope) => {
            const all = [];
            let cursor = '0';
            do {
              const page = await research.assets({ scope, kind: 'strategy', q, limit: 100, cursor });
              if (page.warnings?.some((w) => w === '单策略' || w === '版本')) throw Error('候选未加载完整');
              all.push(...page.items);
              if (page.next_cursor === '') break;
              if (!/^\d+$/.test(page.next_cursor) || Number(page.next_cursor) <= Number(cursor))
                throw Error('候选分页异常');
              cursor = page.next_cursor;
            } while (cursor);
            return all;
          }),
        )
      ).flat();
      const valid = pages.filter((a) =>
        a.kind === 'strategy' && a.id > 0 && a.version_id > 0 && String(a.version ?? '').trim());
      return Array.from(new Map(valid.map((a) => [a.id, a])).values());
    },
  });
  const rows = plan.members,
    total = rows.reduce((x, m) => x + m.weight_units, 0);
  const available = choices.isSuccess && !choices.isFetching
    ? choices.data.filter((a) => !rows.some((m) => m.strategy_id === a.id))
    : [];
  const emptyMessage = q.trim() ? '未找到匹配策略'
    : choices.data?.length ? '所有可用策略均已选取'
    : '尚无可用版本，请先保存单策略或选用已公开策略';
  const patch = (values: Partial<Plan>) => {
    fail('');
    reset(uniqueKey());
    setPlan({ ...plan, ...values });
  };
  function validate(until: number) {
    if (!plan.name.trim()) {
      fail('请输入组合名称');
      return false;
    }
    if (
      rows.length < 2 ||
      rows.some((m) => !m.version_id) ||
      new Set(rows.map((m) => m.strategy_id)).size !== rows.length
    ) {
      go(0);
      fail('请至少选择两个不同单策略，并为每项绑定版本');
      return false;
    }
    if (until > 0 && (total !== 1000000 || rows.some((m) => m.weight_units <= 0))) {
      go(1);
      fail('每项权重须大于零，合计须为 100%');
      return false;
    }
    if (until > 2 && !(plan.drawdown_units > 0 && plan.drawdown_units <= 1000000)) {
      go(3);
      fail('请填写大于 0 且不超过 100% 的回撤上限');
      return false;
    }
    return true;
  }
  async function save() {
    if (busy || !validate(3)) return;
    setBusy(true);
    try {
      const saved = await research.save({
        portfolio_id: plan.portfolio_id,
        expected_version: plan.version,
        request_id: request,
        name: plan.name.trim(),
        members: rows,
        drawdown_units: plan.drawdown_units,
        rebalance: plan.rebalance,
      });
      for (const key of ['portfolio', 'research-assets', 'plan-editor', 'portfolios'])
        qc.invalidateQueries({ queryKey: [key] });
      message.success('已保存组合 V' + saved.version);
      nav('/portfolios/' + saved.portfolio_id, { replace: true });
    } catch (e) {
      fail(e instanceof Error ? e.message : '保存失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="hub">
      <div className="spread">
        <Link to="/strategies?tab=mine&kind=portfolio">← 我的策略</Link>
        <h1>{plan.portfolio_id ? '编辑' : '新建'}组合策略</h1>
        <small>{plan.version ? '基于 V' + plan.version : '草稿'}</small>
      </div>
      <div className="box">
        <Input
          size="large"
          aria-label="组合名称"
          maxLength={60}
          value={plan.name}
          placeholder="组合名称"
          onChange={(e) => patch({ name: e.target.value })}
        />
        <div className="hubtabs">
          {stages.map((s, i) => (
            <button
              key={s}
              aria-selected={i === step}
              onClick={() => {
                go(i);
                fail('');
              }}
            >
              {s}
            </button>
          ))}
        </div>
        {step < 2 && (
          <>
            {step === 0 && (
              <>
                <p>选择已保存的单策略，版本仅在手动切换后更新。</p>
                <Select
                  style={{ width: '100%', marginTop: 12 }}
                  aria-label="搜索我的策略或公开策略"
                  onOpenChange={(open) => { pickerOpen.current = open; }}
                  showSearch={{
                    filterOption: false,
                    searchValue: q,
                    // Ant Design emits an empty search on close, including when focusing Retry.
                    onSearch: (value) => { if (value || pickerOpen.current) search(value); },
                  }}
                  loading={choices.isFetching}
                  notFoundContent={choices.isFetching ? '正在加载候选…' : choices.isError ? null : emptyMessage}
                  placeholder="＋ 搜索我的策略或公开策略"
                  value={null}
                  options={available.map((x) => ({ value: x.id, label: x.name + ' · ' + versionLabel(x.version, x.version_id) }))}
                  onChange={(id) => {
                    const a = available.find((x) => x.id === Number(id));
                    if (!a) return;
                    search('');
                    patch({
                      members: [...rows, { strategy_id: a.id, version_id: a.version_id, weight_units: 0 }],
                    });
                  }}
                />
                {choices.isError && !choices.isFetching && (
                  <Alert
                    type="error"
                    title="候选未加载完整"
                    action={<Button aria-label="重试加载候选" onClick={() => choices.refetch()}>重试</Button>}
                  />
                )}
              </>
            )}
            {rows.map((m) => (
              <MemberRow
                key={m.strategy_id}
                member={m}
                allocate={step === 1}
                update={(n) => patch({ members: rows.map((v) => (v === m ? n : v)) })}
                remove={() => patch({ members: rows.filter((v) => v !== m) })}
              />
            ))}
            <div className="spread">
              <b style={{ color: total === 1000000 ? '#44dcb0' : '#ffc16b' }}>权重合计 {total / 10000}%</b>
              <Button
                disabled={!rows.length}
                onClick={() => {
                  const weights = equalWeights(rows.length);
                  patch({ members: rows.map((m, i) => ({ ...m, weight_units: weights[i] })) });
                }}
              >
                等权分配
              </Button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <p>再平衡方式</p>
            <Select
              style={{ width: '100%' }}
              value={plan.rebalance}
              options={cycles.map(([value, label]) => ({ value, label }))}
              onChange={(rebalance) => patch({ rebalance })}
            />
          </>
        )}
        {step === 3 && (
          <>
            <p>组合最大回撤上限</p>
            <InputNumber
              aria-label="组合最大回撤"
              min={0}
              max={100}
              precision={4}
              suffix="%"
              value={plan.drawdown_units / 10000}
              onChange={(v) => patch({ drawdown_units: Math.round(Number(v) * 10000) })}
            />
            <p>
              {rows.length} 个子策略 · {cycles.find((x) => x[0] === plan.rebalance)?.[1]}
            </p>
          </>
        )}
        <Alert style={{ marginTop: 16 }} type="info" title="组合回测暂未开放，调仓和风控仅随版本保存。" />
        {error && <Alert type="error" title={error} />}
        <div className="spread actions">
          <Button disabled={!step} onClick={() => go(step - 1)}>
            上一步
          </Button>
          <div className="flow">
            {step < 3 && (
              <Button
                onClick={() => {
                  if (validate(step)) go(step + 1);
                }}
              >
                下一步
              </Button>
            )}
            <Button loading={busy} type="primary" onClick={save}>
              保存版本
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
