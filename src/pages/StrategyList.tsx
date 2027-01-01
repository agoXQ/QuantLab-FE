import LoadState from '@/components/LoadState';
import StrategyCard from '@/features/research/StrategyCard';
import DeleteMenu from '@/features/research/DeleteMenu';
import RunDialog, { type Target } from '@/features/research/RunDialog';
import { useState } from 'react';
import { Alert, App, Button, Dropdown, Empty, Input, Select, Tag } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoginPath } from '@/utils/loginRedirect';
import { useTokenStore } from '@/store/auth';
import { strategyApi } from '@/api/strategy';
import { research, type Asset } from '@/api/researchHub';
import { assetKey, initialTab, tabs, uniqueKey, versionLabel } from '@/features/research/hub';
import { colors } from '@/features/research/Metrics';
import Backtests from './Backtests';
import '@/features/research/hub.css';
export default function StrategyList() {
  const logged = useTokenStore((s) => s.isAuthenticated),
    uid = useTokenStore((s) => s.userId);
  const [params, set] = useSearchParams(),
    nav = useNavigate(),
    login = useLoginPath();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const tab = initialTab(params.get('tab'), logged),
    square = tab === 'square';
  const kind = params.get('kind') || 'all',
    q = params.get('q') || '',
    sort = params.get('sort') || 'updated',
    cursor = params.get('cursor') || '0';
  const [target, setTarget] = useState<Target & { owner: typeof uid }>();
  function open(next?: Target) {
    setTarget(next && { ...next, owner: uid });
  }
  const [busy, pending] = useState('');
  function change(values: Record<string, string>, replace = false) {
    const p = new URLSearchParams(params);
    p.delete('cursor');
    for (const [k, v] of Object.entries(values)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    set(p, { replace });
  }
  const query = useQuery({
    queryKey: ['research-assets', uid, tab, kind, q, sort, cursor],
    queryFn: () => research.assets({ scope: tab, kind, q, sort, cursor, limit: 20 }),
    enabled: (logged || square) && (tab === 'mine' || square),
    retry: false,
  });
  if (!logged && !square) return <Navigate to={login} replace />;
  async function copy(a: Asset) {
    if (!logged) return nav(login);
    if (a.kind === 'portfolio') return nav('/portfolios/new?copy=' + a.id + '&version=' + a.version_id);
    pending(assetKey(a));
    try {
      const id = await strategyApi.fork(a.id);
      if (!id) throw Error();
      nav('/strategies/' + id + '/edit');
    } catch {
      message.error('复制失败，请稍后重试');
    } finally {
      pending('');
    }
  }
  async function refreshAssets(deleted: boolean) {
    const queryKey = ['research-assets', uid];
    await qc.cancelQueries({ queryKey });
    await qc.invalidateQueries({ queryKey, refetchType: 'none' });
    const result = await query.refetch();
    if (
      deleted &&
      result.isSuccess &&
      !result.data.warnings?.length &&
      !result.data.items.length &&
      +cursor
    ) {
      change({}, true);
    }
  }
  const data = query.data;
  return (
    <section className="hub">
      <div className="spread">
        <h1>策略研究</h1>
        {logged && (
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: '/strategies/new?blank=new', label: '新建单策略' },
                { key: '/portfolios/new', label: '新建组合策略' },
              ],
              onClick: ({ key }) => nav(key.endsWith('=new') ? '/strategies/new?blank=' + uniqueKey() : key),
            }}
          >
            <Button type="primary">＋ 新建</Button>
          </Dropdown>
        )}
      </div>
      <div className="hubtabs" role="tablist">
        {tabs.map(([key, name]) => (
          <button key={key} role="tab" aria-selected={key === tab} onClick={() => change({ tab: key })}>
            {name}
          </button>
        ))}
      </div>
      {tab === 'runs' || tab === 'compare' ? (
        <Backtests open={open} compare={tab === 'compare'} />
      ) : (
        <>
          <div className="toolbar">
            <div className="choices">
              {['全部', '单策略', '组合策略'].map((name, i) => {
                const v = ['all', 'strategy', 'portfolio'][i];
                return (
                  <button
                    className="choice"
                    key={v}
                    aria-pressed={kind === v}
                    onClick={() => change({ kind: v })}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <Input
              allowClear
              className="search"
              placeholder="搜索策略名称"
              value={q}
              onChange={(e) => change({ q: e.target.value }, true)}
            />
            {!square && (
              <Select
                aria-label="排序"
                value={sort}
                onChange={(value) => change({ sort: value })}
                options={[
                  { value: 'updated', label: '最近编辑' },
                  { value: 'return', label: '累计收益' },
                ]}
              />
            )}
          </div>
          <LoadState query={query} hasContent={!!data?.items.length} label="列表">
            {data && (
              <>
                {!!data.warnings?.length && (
                  <Alert
                    type="warning"
                    title={data.warnings.join('、') + '暂不可用，当前仅按更新时间展示已加载内容'}
                    action={<Button onClick={() => query.refetch()}>重试</Button>}
                  />
                )}
                {!data.items.length && !data.warnings?.length && (
                  <Empty description="暂无匹配的策略">
                    <Button onClick={() => change({ kind: '', q: '' })}>清空筛选</Button>
                  </Empty>
                )}
                {data.items.map((a) => {
                  const mix = a.kind === 'portfolio',
                    path = (mix ? '/portfolios/' : '/strategies/') + a.id;
                  const remove = !square && (
                    <DeleteMenu
                      id={a.id}
                      name={a.name}
                      label={mix ? '删除组合策略' : '删除策略'}
                      impact={
                        mix
                          ? '仅删除该组合，保留全部子策略。'
                          : (a.published ? '此策略将从广场下架。' : '') +
                            '策略将归档并转为私有，保留历史版本和回测。'
                      }
                      remove={async () => {
                        await research.deleteAsset(a);
                        if (mix) return;
                        for (const key of [
                          'strategy-backtests',
                          'strategy-versions',
                          'strategy-deep',
                          'strategy',
                        ]) {
                          qc.removeQueries({ queryKey: [key, a.id, uid] });
                        }
                        const queryKey = ['forward', uid, 'picker'];
                        await qc.cancelQueries({ queryKey });
                        qc.removeQueries({ queryKey });
                        try {
                          localStorage.setItem('forward-removed-' + uid, String(a.id));
                        } catch {
                          /* A focused tab also revalidates with the server. */
                        }
                      }}
                      refresh={refreshAssets}
                    />
                  );
                  if (!square && !mix && uid)
                    return (
                      <StrategyCard
                        key={uid + ':' + assetKey(a)}
                        uid={uid}
                        asset={a}
                        warning={!!data.warnings?.includes('回测')}
                        open={open}
                      >
                        {remove}
                      </StrategyCard>
                    );
                  return (
                    <article className="entry" key={assetKey(a)}>
                      <div>
                        <h3>
                          {a.name} <Tag color={mix ? 'purple' : 'blue'}>{mix ? '组合策略' : '单策略'}</Tag>
                        </h3>
                        <small>
                          {a.version_id
                            ? mix && a.version
                              ? 'V' + a.version.replace(/^v/i, '')
                              : versionLabel(a.version, a.version_id)
                            : '未保存版本'}{' '}
                          · {a.published ? '已发布' : '草稿'}
                          {mix ? ' · ' + (a.members?.length || 0) + ' 个子策略' : ''}
                        </small>
                        {mix && (
                          <div className="strip">
                            {a.members?.map((m, i) => (
                              <i
                                key={m.strategy_id}
                                title={m.weight + '%'}
                                style={{ width: m.weight + '%', background: colors[i % colors.length] }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        {square ? (
                          <small>公开 · {new Date(a.updated_at * 1000).toLocaleDateString()} 更新</small>
                        ) : (
                          <small>组合回测暂未开放</small>
                        )}
                      </div>
                      <div className="flow">
                        {square ? (
                          <Button loading={busy === assetKey(a)} onClick={() => copy(a)}>
                            复制到我的策略
                          </Button>
                        ) : (
                          <>
                            <Button onClick={() => nav(path + '/edit')}>编辑</Button>
                            <Button
                              className="accent"
                              disabled={mix || !a.version_id}
                              onClick={() => open({ id: a.id, version: a.version_id, title: a.name })}
                            >
                              回测
                            </Button>
                          </>
                        )}
                        <Button type="text" onClick={() => nav(path)}>
                          详情
                        </Button>
                        {remove}
                      </div>
                    </article>
                  );
                })}
                {data.total > 20 && (
                  <div className="pager">
                    <Button
                      disabled={+cursor === 0}
                      onClick={() => change({ cursor: String(Math.max(0, +cursor - 20)) })}
                    >
                      上一页
                    </Button>
                    {Math.floor(+cursor / 20) + 1} / {Math.ceil(data.total / 20)}
                    <Button disabled={!data.next_cursor} onClick={() => change({ cursor: data.next_cursor })}>
                      下一页
                    </Button>
                  </div>
                )}
              </>
            )}
          </LoadState>
        </>
      )}
      {target && target.owner === uid && <RunDialog target={target} onClose={() => open(undefined)} />}
    </section>
  );
}
