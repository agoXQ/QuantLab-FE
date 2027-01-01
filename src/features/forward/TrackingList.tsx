import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Alert, Button, Empty, Modal, Spin } from 'antd';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';
import { send, token, useAccounts, type Account } from './api';

export const status: Record<string, string> = {
  active: '运行中',
  scheduled: '已预约',
  stopped: '已停止',
  withdrawn: '已退赛',
  finished: '已结束',
};
export const money = (x: unknown) =>
  x == null ? '—' : Number(x).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (x: unknown) => (x == null ? '—' : (Number(x) * 100).toFixed(2) + '%');
export function signed(v?: string, percent = false) {
  if (v == null) return '—';
  const raw = percent ? pct(v) : money(v);
  const zero = /^-?0\.00%?$/.test(raw);
  return (
    <span className={zero ? '' : Number(v) > 0 ? 'fw-up' : 'fw-down'}>
      {zero ? raw.replace('-', '') : Number(v) > 0 ? '+' + raw : raw}
    </span>
  );
}

export function useSyncAccounts() {
  const owner = useTokenStore((s) => s.userId),
    qc = useQueryClient();
  useEffect(() => {
    if (!owner) return;
    const refresh = (e: StorageEvent) => {
      if (e.key !== 'fw-change-' + owner) return;
      const id = e.newValue?.split('-')[0];
      if (id) void qc.resetQueries({ queryKey: ['forward', owner, 'accounts/' + id] });
      void qc.invalidateQueries({ queryKey: ['forward', owner, 'list'] });
    };
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) void qc.resetQueries({ queryKey: ['forward', owner] });
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, [owner, qc]);
}
export function notifyAccounts(owner: number | null, id: string) {
  try {
    localStorage.setItem('fw-change-' + owner, id + '-' + Date.now());
  } catch {
    /* Refresh on focus when storage is disabled. */
  }
}

export function ManageAccount({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const qc = useQueryClient(),
    owner = useTokenStore((s) => s.userId);
  const [error, fail] = useState(''),
    [saving, save] = useState(false),
    [uncertain, check] = useState(false);
  const request = useRef(token());
  const removing = ['stopped', 'withdrawn', 'finished'].includes(a.status),
    contest = a.mode === 'contest';
  const base = 'accounts/' + a.account_id;
  async function confirm() {
    if (saving) return;
    save(true);
    try {
      if (uncertain) {
        const r = await apiClient.get<Account>('/forward/' + base).catch((e) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        });
        if (r && r.data.status === a.status) {
          check(false);
          fail('状态尚未变化，可用原请求重试');
          return;
        }
      } else await send(base + (removing ? '/remove' : '/stop'), {}, request.current);
      if (owner !== useTokenStore.getState().userId) return;
      const key = ['forward', owner];
      await qc.cancelQueries({ queryKey: key });
      if (removing)
        qc.removeQueries({
          predicate: (q) =>
            q.queryKey[0] === 'forward' &&
            q.queryKey[1] === owner &&
            [base, base + '/orders', base + '/daily'].includes(String(q.queryKey[2])),
        });
      notifyAccounts(owner, a.account_id);
      await qc.invalidateQueries({ queryKey: key });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        fail(e.message);
        void qc.invalidateQueries({ queryKey: ['forward', owner] });
      } else {
        check(true);
        fail('操作结果待核实，请刷新状态后再试。');
      }
    } finally {
      save(false);
    }
  }
  return (
    <Modal
      open
      onCancel={() => {
        if (!saving) onClose();
      }}
      confirmLoading={saving}
      onOk={confirm}
      title={removing ? '删除跟踪记录？' : contest ? '确认退出比赛？' : '停止跟踪？'}
      okButtonProps={{ danger: removing }}
      okText={uncertain ? '核实状态' : removing ? '确认删除' : contest ? '确认退赛' : '确认停止'}
      cancelText="取消"
    >
      <p className="fw-confirm">
        {a.title} · {a.version_no} · #{a.account_id}
      </p>
      {removing ? (
        <p>
          将从个人列表移除，个人历史和明细将无法再访问。原策略保留。{contest && '公开成绩和参赛记录保留。'}
        </p>
      ) : (
        <p>待执行计划将取消，持仓与估值冻结。{contest && '已有成绩保留公开，退出排名后本期不能重入。'}</p>
      )}
      {error && <Alert type="error" title={error} />}
    </Modal>
  );
}

function Metrics({ a }: { a: Account }) {
  const s = a.settlement;
  return (
    <>
      <span className="fw-asset">
        <small>总资产（元）</small>
        {money(s?.equity)}
      </span>
      <span className="fw-dd">
        <small>最大回撤</small>
        {pct(s?.max_drawdown)}
      </span>
      <span className="fw-date">
        <small>最近结算</small>
        {s?.date ?? '—'}
      </span>
    </>
  );
}

export function TrackingList({ newLink }: { newLink: React.ReactNode }) {
  const [params, set] = useSearchParams(),
    location = useLocation(),
    owner = useTokenStore((s) => s.userId);
  const group = params.get('group') === 'stopped' ? 'stopped' : 'tracking';
  const query = useAccounts(group),
    page = query.data?.pages[0];
  const rows = Array.from(
    new Map(query.data?.pages.flatMap((p) => p.items).map((a) => [a.account_id, a])).values(),
  );
  const key = 'fw-view-' + owner + '-' + location.key;
  const [saved] = useState(
    () =>
      JSON.parse(sessionStorage.getItem(key) || 'null') as {
        expanded: string;
        id: string;
        top: number;
        pages: number;
      } | null,
  );
  const [expanded, expand] = useState(saved?.expanded || ''),
    [target, manage] = useState<Account>();
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!saved || restored.current || !page || query.isFetching || query.isError) return;
    if ((query.data?.pages.length ?? 0) < saved.pages && query.hasNextPage) {
      void query.fetchNextPage();
      return;
    }
    const row = document.getElementById('fw-row-' + saved.id) ?? document.querySelector('.fw-row');
    if (row) window.scrollBy(0, row.getBoundingClientRect().top - saved.top);
    restored.current = true;
  }, [saved, query, page]);
  const quota = page?.quota;
  return (
    <>
      <div className="fw-line">
        <div className="fw-groups">
          {(['tracking', 'stopped'] as const).map((g) => (
            <button
              key={g}
              aria-pressed={g === group}
              onClick={() => {
                if (group !== g) set(g === 'tracking' ? {} : { group: g });
              }}
            >
              {g === 'tracking' ? '跟踪中' : '已停止'} <b>{page?.counts[g] ?? '—'}</b>
            </button>
          ))}
        </div>
        <div className="fw-line fw-tools">
          <span className="fw-count">
            已用名额 <b>{quota ? quota.used + '/' + quota.limit : '—'}</b>
          </span>
          {newLink}
        </div>
      </div>
      {quota && quota.used >= quota.limit && (
        <Alert type="warning" title="跟踪名额已满，请先停止跟踪或退出比赛" />
      )}
      {query.isError ? (
        <Alert
          type="error"
          title="模拟盘列表加载失败"
          action={<Button onClick={() => query.refetch()}>重试</Button>}
        />
      ) : !page ? (
        <Spin />
      ) : !rows.length ? (
        <Empty
          description={
            !page.counts.tracking && !page.counts.stopped
              ? '尚未开启模拟盘，点击「开启模拟盘」开始跟踪'
              : group === 'tracking'
                ? '暂无跟踪中的模拟盘'
                : '暂无已停止记录'
          }
        />
      ) : (
        <div className="fw-ledger">
          <div className="fw-row-head" aria-hidden>
            <div className="fw-row-main">
              <span>策略 / 版本</span>
              <span>
                累计收益率<small>结算日盈亏</small>
              </span>
              <span className="fw-pnl">结算日盈亏（元）</span>
              <span className="fw-asset">总资产（元）</span>
              <span className="fw-dd">最大回撤</span>
              <span className="fw-date">最近结算</span>
            </div>
          </div>
          <ul>
            {rows.map((a) => {
              const id = a.account_id,
                s = a.settlement,
                open = expanded === id;
              const link = {
                to: '/forward?id=' + id,
                state: { fromList: true, group },
                onClick: () =>
                  sessionStorage.setItem(
                    key,
                    JSON.stringify({
                      expanded,
                      id,
                      pages: query.data?.pages.length,
                      top: document.getElementById('fw-row-' + id)?.getBoundingClientRect().top ?? 0,
                    }),
                  ),
              };
              const pnl = signed(s?.daily_pnl);
              return (
                <li key={id} className="fw-row" id={'fw-row-' + id}>
                  <Link className="fw-row-main" {...link}>
                    <span className="fw-identity">
                      <strong>{a.title}</strong>
                      <span className="fw-sub">
                        <i className={a.blocked_reason && group === 'tracking' ? 'blocked' : group}>
                          {a.blocked_reason && group === 'tracking' ? '等待补数' : status[a.status]}
                        </i>{' '}
                        {a.version_no} ·{' '}
                        {a.mode === 'contest' ? '参赛 · ' + (a.season_title || '#' + a.season_id) : '私密'} ·
                        #{id}
                      </span>
                      {!s && <span className="fw-muted">尚未结算</span>}
                    </span>
                    <span className="fw-return">
                      <b>{signed(s?.return_rate, true)}</b>
                      <small>{pnl}</small>
                    </span>
                    <span className="fw-pnl">{pnl}</span>
                    <Metrics a={a} />
                  </Link>
                  <button
                    className="fw-toggle"
                    aria-label={open ? '收起' : '展开'}
                    aria-expanded={open}
                    aria-controls={'fw-more-' + id}
                    onClick={() => expand(open ? '' : id)}
                  >
                    {open ? <DownOutlined /> : <RightOutlined />}
                  </button>
                  <div className="fw-more" hidden={!open} id={'fw-more-' + id}>
                    <Metrics a={a} />
                    <div className="fw-actions">
                      <Link {...link}>查看详情</Link>
                      <Button
                        aria-label={group === 'stopped' ? '删除' : undefined}
                        danger={group === 'stopped'}
                        onClick={() => manage(a)}
                      >
                        {group === 'stopped' ? '删除' : a.mode === 'contest' ? '退出比赛' : '停止跟踪'}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {query.hasNextPage && (
        <Button loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          加载更多
        </Button>
      )}
      {target && <ManageAccount account={target} onClose={() => manage(undefined)} />}
    </>
  );
}
