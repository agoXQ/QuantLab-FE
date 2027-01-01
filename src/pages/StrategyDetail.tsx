import { useState } from 'react';
import { useTrendSelection } from '@/features/research/useStrategyTrend';
import { useStrategyVersions } from '@/features/research/useStrategyVersions';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { App, Alert, Button, Empty, Popover, Skeleton } from 'antd';
import {
  ArrowLeftOutlined,
  EditOutlined,
  FilterOutlined,
  InfoCircleOutlined,
  LineChartOutlined,
  PlayCircleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { strategyApi } from '@/api/strategy';
import { strategyRuns } from '@/api/researchHub';
import { ApiError } from '@/api/client';
import { useLoginPath } from '@/utils/loginRedirect';
import { useTokenStore } from '@/store/auth';
import { versionLabel } from '@/features/research/hub';
import StrategyTrend from '@/features/research/StrategyTrend';
import { parseVersion, indexRuns } from '@/features/research/strategyReview';
import { Comparison, Records, destinations } from '@/features/research/StrategyComparison';
import StrategyPreview from '@/features/research/StrategyPreview';
import StrategyShare from '@/features/research/StrategyShare';
import '@/features/research/strategyDetail.css';

function denied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}
function useRuns(sid: number, uid: number | undefined, version?: number) {
  return useQuery({
    queryKey: ['strategy-backtests', sid, uid, 'detail', version],
    gcTime: 0,
    enabled: !!sid && !!uid,
    select: indexRuns,
    retry: false,
    queryFn: async ({ signal }) => {
      const data = await strategyRuns(sid, version, 100, signal);
      return {
        ...data,
        items: (data.items ?? []).filter(
          (j) => j.user_id === uid && j.strategy_id === sid && (!version || j.version_id === version),
        ),
      };
    },
  });
}

export default function StrategyDetail() {
  const { id } = useParams();
  const uid = useTokenStore((s) => s.userId);
  const sid = Number(id);
  if (!Number.isSafeInteger(sid) || sid < 1) return <Empty description="策略不存在" />;
  return <Detail key={uid + ':' + sid} sid={sid} uid={uid || undefined} />;
}

function Detail({ sid, uid }: { sid: number; uid?: number }) {
  const login = useLoginPath(),
    nav = useNavigate(),
    qc = useQueryClient();
  const { message } = App.useApp();
  const [params, setParams] = useSearchParams();
  const selected = parseVersion(params);
  function choose(id?: number) {
    pin();
    const next = new URLSearchParams(params);
    if (id) next.set('version_id', String(id));
    else next.delete('version_id');
    setParams(next, { preventScrollReset: true, state: { keepStrategyScroll: true } });
  }
  const fork = useMutation({
    mutationFn: () => strategyApi.fork(sid),
    onSuccess: (id) => {
      if (!id) return message.error('未返回新策略 ID，请刷新列表确认');
      void qc.invalidateQueries({ queryKey: ['research-assets', uid] });
      nav('/strategies/' + id + '/edit');
    },
    onError: (e) => message.error(e.message || '复制失败'),
  });
  const strategy = useQuery({
    queryKey: ['strategy', sid, uid],
    queryFn: () => strategyApi.get(sid),
    retry: false,
  });
  const s = strategy.data;
  const {
    current,
    versions,
    active,
    loading,
    error,
    pin,
    retry,
    requested,
    directorySize,
    checking,
    retryPinned,
  } = useStrategyVersions(sid, s, selected);
  const [restricted, setRestricted] = useState(false);
  const runsUser = restricted ? undefined : uid;
  const all = useRuns(sid, s?.id === sid ? runsUser : undefined);
  const specific = useRuns(sid, selected && active ? runsUser : undefined, selected || undefined);
  const records = selected ? specific : all;
  // A denial overrides any previously successful snapshot from the other scope.
  const blocked = restricted || denied(all.error) || denied(records.error);
  const overview = all.isSuccess && !blocked ? all.data : undefined;
  const runs = records.isSuccess && !blocked ? records.data : undefined;
  const trend = useTrendSelection(
    String(selected) + ':' + active?.id,
    !error && !loading ? active?.id : undefined,
    overview,
    runs,
  );
  const source = trend.source;
  const job = source?.job;
  const trendLabel = versionLabel(
    versions.find((v) => v.id === job?.version_id)?.version_no,
    job?.version_id,
  );
  const retryRecords = () => {
    if (restricted) {
      setRestricted(false);
      trend.reset();
      return;
    }
    if (blocked && records !== all) void all.refetch();
    void records.refetch();
  };

  if (strategy.isLoading) return <Skeleton active />;
  if (denied(strategy.error))
    return (
      <Empty
        description={
          strategy.error instanceof ApiError && strategy.error.status === 404
            ? '策略不存在或未公开'
            : '此策略需要访问权限'
        }
      >
        {!uid && <Link to={login}>登录查看</Link>}
      </Empty>
    );
  if (strategy.isError)
    return (
      <Alert
        type="error"
        title="策略加载失败"
        action={<Button onClick={() => strategy.refetch()}>重试</Button>}
      />
    );
  if (!s || s.id !== sid) return <Empty description="策略不存在" />;
  const notice = loading ? (
    '正在加载版本…'
  ) : error && !denied(error) ? (
    <button className="plain" onClick={retry}>
      版本加载失败，重试
    </button>
  ) : selected === null || requested || error ? (
    '版本不可用，请重新选择'
  ) : undefined;
  const owner = !!uid && uid === s.author_id;
  const currentLabel = versionLabel(versions.find((v) => v.id === current)?.version_no, current);
  const label = versionLabel(active?.version_no, active?.id);
  const editing = active && active.id !== current ? '编辑最新版' : '编辑';
  const paths = destinations(sid, active?.id ?? 0);
  const disabled = !active || active.can_execute_strategy === false;
  const author = s.author_name || (s.author_id ? '用户 #' + s.author_id : '匿名用户');
  return (
    <div className="strategy-detail">
      <div className="workspace">
        <div className="toolbar">
          <div className="row back">
            <button className="plain return" aria-label="返回列表" onClick={() => nav('/strategies')}>
              <ArrowLeftOutlined />
            </button>
            <h2>{s.title}</h2>
            <Popover
              trigger="click"
              title={s.title}
              content={
                <div style={{ maxWidth: 'min(340px,78vw)', overflowWrap: 'anywhere' }}>
                  <p>{s.description || '暂无描述'}</p>
                  <p>
                    作者 {uid && s.author_id ? <Link to={'/u/' + s.author_id}>{author}</Link> : author} ·{' '}
                    {dayjs.unix(s.created_at).format('YYYY-MM-DD')}
                  </p>
                  <p>
                    收藏 {s.favorite_count ?? 0} Fork {s.fork_count ?? 0} 浏览 {s.view_count ?? 0}
                  </p>
                  <Button loading={fork.isPending} onClick={() => (uid ? fork.mutate() : nav(login))}>
                    {uid ? '复制到我的策略' : '登录后复制策略'}
                  </Button>
                  <Link style={{ marginLeft: 12 }} to="/learn/backtest">
                    示例回测
                  </Link>
                </div>
              }
            >
              <button className="plain" aria-label="策略信息与复制">
                <span className="badge">{['', '草稿', '已发布', '已归档'][s.status]}</span>
                <InfoCircleOutlined />
              </button>
            </Popover>
            {owner ? (
              <>
                <button
                  className="plain"
                  aria-label={editing}
                  title={'当前版本 ' + currentLabel}
                  onClick={() => nav('/strategies/' + sid + '/edit')}
                >
                  <EditOutlined />
                  <span>{editing}</span>
                </button>
                <StrategyShare
                  compact
                  sid={sid}
                  currentId={current}
                  currentLabel={currentLabel}
                  version={active?.id}
                  onCurrent={() => choose(current)}
                />
              </>
            ) : (
              <Button loading={fork.isPending} onClick={() => (uid ? fork.mutate() : nav(login))}>
                {uid ? '复制到我的策略' : '登录后复制策略'}
              </Button>
            )}
          </div>
          <div className="actions">
            <button disabled={disabled} onClick={() => nav(paths.screen)}>
              <FilterOutlined aria-hidden />
              选股
            </button>
            <button disabled={disabled} onClick={() => nav(paths.train)}>
              <ThunderboltOutlined aria-hidden />
              选股训练
            </button>
            {owner && import.meta.env.VITE_FORWARD_ENABLED === 'true' && (
              <button
                disabled={disabled}
                onClick={() => nav('/forward/new?strategy=' + sid + '&version=' + active!.id)}
              >
                <LineChartOutlined aria-hidden />
                开启模拟盘
              </button>
            )}
            <button disabled={disabled} className="primary" onClick={() => nav(paths.backtest)}>
              <PlayCircleOutlined aria-hidden />
              回测 {active && <small>{label}</small>}
            </button>
          </div>
        </div>
        {(versions.length > 0 || selected !== undefined) && (
          <Comparison
            sid={sid}
            previewId={!error && !loading ? active?.id : undefined}
            checking={checking || strategy.isFetching}
            retryPinned={retryPinned}
            directorySize={directorySize}
            versions={versions}
            current={current}
            selected={selected}
            choose={choose}
            data={overview}
            retry={selected && active && all.isError && !blocked ? () => all.refetch() : undefined}
          />
        )}
        <div className="lower">
          <StrategyPreview version={active} notice={notice} />
          {uid && (selected === undefined || active) && (
            <Records
              key={selected ?? 'all'}
              versions={versions}
              scope={selected ? label : '全部版本'}
              trendJobId={job?.id}
              pick={active && !error && !loading ? trend.pick : undefined}
              locator={trend.locator}
              data={runs}
              retry={records.isError || blocked ? retryRecords : undefined}
            />
          )}
        </div>
        {source && (
          <StrategyTrend
            key={source.job.version_id + ':' + source.job.id}
            label={trendLabel}
            source={source}
            control={trend}
            restrict={setRestricted}
          />
        )}
        {restricted && (
          <div role="alert" className="hint">
            回测权限或身份已变化，请刷新记录
          </div>
        )}
        {!blocked && !source && (trend.chosen || trend.restored) && (
          <div role="status" className="hint">
            {trend.chosen ? '当前记录已不在可用范围内' : '暂无可用走势'}
            {trend.chosen && (
              <button className="plain mint" onClick={trend.reset}>
                回到最新
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
