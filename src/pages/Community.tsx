import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { Alert, App, Button, Empty, Modal, Skeleton, Tag } from 'antd';
import {
  CommentOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import CommunityReactions, { useReactionPages } from '@/components/CommunityReactions';
import { DailyChart, DailyVote, usePollPages } from '@/components/DailyVote';
import { communityApi } from '@/api/community';
import { ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';
import { loginPath, useLoginPath } from '@/utils/loginRedirect';
import CommunityPublishModal, { type CommunityPublishTarget } from '@/components/CommunityPublishModal';
import type { CommunityContent, CommunityFeedItem, Page } from '@/types';
import './community.css';

const boards = {
  all: '全部',
  stock: '个股预测',
  formula: '公式讨论',
  research: '策略研究',
  training: '训练复盘',
  general: '综合交流',
};
type Board = keyof typeof boards;
const types: Record<string, [string, string]> = {
  stock_prediction: ['个股预测', 'geekblue'],
  formula: ['公式', 'cyan'],
  strategy: ['策略', 'green'],
  backtest: ['回测', 'blue'],
  portfolio: ['组合', 'purple'],
  training: ['训练复盘', 'gold'],
  prediction: ['行情模型', 'blue'],
  post: ['动态', 'default'],
};
const rules: Record<string, string> = {
  stock_select: '选股',
  buy_rule: '买入',
  sell_rule: '卖出',
  risk_rule: '风控',
  ranking_rule: '排序',
  position_rule: '仓位',
  rebalance_rule: '调仓',
};
const presets: Partial<Record<Board, CommunityPublishTarget>> = {
  formula: { contentType: 'formula' },
  research: { contentType: 'strategy' },
  training: { contentType: 'training' },
  general: { contentType: 'post' },
};
const objects: Record<string, string> = {
  strategy: 'strategies',
  backtest: 'backtests',
  portfolio: 'portfolios',
  training: 'trainings/records',
};
function boardOf(value: string | null): Board {
  return value && Object.hasOwn(boards, value) ? (value as Board) : 'all';
}
function path(board: Board, mine = false) {
  const params = new URLSearchParams();
  if (board !== 'all') params.set('board', board);
  if (mine) params.set('scope', 'mine');
  return '/community' + (params.size ? '?' + params : '');
}
// Use only the immutable object key for the chart when poll reads are offline.
function chartTarget(c?: CommunityContent) {
  if (c?.content_type !== 'stock_prediction' || !Number.isSafeInteger(c.object_id) || !c.created_at) return;
  const day = new Date(c.created_at * 1000 + 8 * 3600000).toISOString().slice(0, 10);
  const code = String(c.object_id % 1000000).padStart(6, '0');
  if (code === '000000' || day.replaceAll('-', '') + code !== String(c.object_id)) return;
  const marker = c.title.indexOf('（' + code + '）');
  if (marker <= 0) return;
  return { name: c.title.slice(0, marker), code, vote_date: day };
}
function Tools({ content: c }: { content: CommunityContent }) {
  const { userId } = useTokenStore();
  const location = useLocation();
  const destination = (page: string) =>
    userId
      ? page + '?community_id=' + c.id
      : loginPath(location.pathname + location.search + '#post-' + c.id);
  const f = c.formula;
  if (c.content_type !== 'formula') return null;
  if (!f?.can_screen && !f?.can_train)
    return (
      <span className="post-note">
        {
          {
            unverified: '未核实公式来源',
            changed: '来源已变更',
            unsupported: '此用途不支持选股或训练',
            unavailable: '来源暂不可用，请刷新',
          }[f?.reason ?? 'unverified']
        }
      </span>
    );
  return (
    <>
      {f.can_screen && (
        <Link state={{ fromCommunity: true }} to={destination('/formulas/screener')}>
          公式选股
        </Link>
      )}
      {f.can_train && (
        <Link state={{ fromCommunity: true }} to={destination('/trainings')}>
          K 线训练
        </Link>
      )}
    </>
  );
}

function DeletePost({ post, viewer }: { post: CommunityContent; viewer: number }) {
  const qc = useQueryClient(),
    { message } = App.useApp();
  const [mode, setMode] = useState<'idle' | 'confirm' | 'busy' | 'unknown'>('idle');
  const lock = useRef(false);
  const unknown = useRef(false);
  const run = async () => {
    if (lock.current || useTokenStore.getState().userId !== viewer) return;
    lock.current = true;
    setMode('busy');
    try {
      let removed = false;
      if (!unknown.current) {
        try {
          await communityApi.remove(viewer, post.id);
          removed = true;
        } catch (e) {
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            setMode('idle');
            message.error(e.message);
            if ([403, 404].includes(e.status)) void qc.invalidateQueries({ queryKey: ['community-feed'] });
            return;
          }
        }
      }
      if (!removed) {
        unknown.current = true;
        removed = await communityApi.deletionState(viewer, post.id);
        unknown.current = false;
      }
      if (!removed) {
        setMode('idle');
        message.info('帖子仍在，如需删除请重新确认');
        return;
      }
      await qc.cancelQueries({ queryKey: ['community-feed'] });
      if (useTokenStore.getState().userId !== viewer) return;
      qc.setQueriesData<InfiniteData<Page<CommunityFeedItem>>>(
        { queryKey: ['community-feed'] },
        (old) =>
          old && {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.filter((row) => row.content.id !== post.id),
            })),
          },
      );
      for (const name of ['community-comments', 'community-content'])
        qc.removeQueries({ queryKey: [name, post.id] });
      for (const name of [
        'community-feed',
        'community-profile',
        'community-user-contents',
        'community-reactions',
        'stock-prediction-poll',
        'prediction-batch',
      ])
        void qc.invalidateQueries({ queryKey: [name] });
      message.success('帖子已删除');
    } catch {
      setMode('unknown');
    } finally {
      lock.current = false;
    }
  };
  return (
    <>
      <Button
        type="text"
        danger
        icon={<DeleteOutlined />}
        size="small"
        aria-label="删除帖子"
        onClick={() => setMode(unknown.current ? 'unknown' : 'confirm')}
      >
        删除
      </Button>
      <Modal
        title={mode === 'unknown' ? '删除结果尚未确认' : '删除这条发布？'}
        open={mode !== 'idle'}
        okText={mode === 'unknown' ? '核对状态' : '确认删除'}
        okButtonProps={{ danger: mode === 'confirm' }}
        confirmLoading={mode === 'busy'}
        onOk={run}
        cancelText="取消"
        onCancel={() => {
          if (!lock.current) setMode('idle');
        }}
      >
        <strong style={{ overflowWrap: 'anywhere' }}>{post.title}</strong>
        <p>帖子及评论将不可见，删除后无法自行恢复。原公式及其公开状态、策略、训练记录和独立投票不受影响。</p>
      </Modal>
    </>
  );
}

export default function Community() {
  const viewer = useTokenStore((s) => s.userId);
  return <CommunityBoard key={viewer ?? 'guest'} viewer={viewer} />;
}
function CommunityBoard({ viewer }: { viewer: number | null }) {
  const [params] = useSearchParams(),
    location = useLocation(),
    navigate = useNavigate();
  const board = boardOf(params.get('board')),
    mine = params.get('scope') === 'mine';
  const scope = mine ? 'mine' : 'public',
    source = path(board, mine);
  const login = useLoginPath(),
    qc = useQueryClient();
  const [publish, setPublish] = useState(false);
  const [chart, setChart] = useState<number>();
  const backKey = 'community-public-' + viewer;
  const feed = useInfiniteQuery({
    queryKey: ['community-feed', viewer, scope, board],
    enabled: !mine || !!viewer,
    initialPageParam: '',
    retry: false,
    queryFn: ({ pageParam, signal }) =>
      communityApi.boards(viewer, { board, scope, limit: 20, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => (last.cursor?.has_more ? last.cursor.next_cursor : undefined),
  });
  const pages = useMemo(() => feed.data?.pages.map((p) => p.items) ?? [], [feed.data]);
  const rows = pages.flat();
  const reactions = useReactionPages(pages.map((p) => p.map((i) => i.content.id)));
  const polls = usePollPages(
    pages.map((p) => p.filter((i) => i.content.content_type === 'stock_prediction').map((i) => i.content.id)),
  );
  const current = polls(chart ?? 0);
  const chartItem = current.item ?? chartTarget(rows.find((row) => row.content.id === chart)?.content);
  const openChart = (id: number) => {
    setChart(id);
    void polls(id).reload();
  };
  const closeChart = () => {
    setChart(undefined);
    if (location.hash.startsWith('#chart-')) navigate(source, { replace: true });
  };
  const anchorKey = 'community-position-' + viewer + source;
  const restored = useRef('');
  useEffect(() => {
    if (location.search !== source.slice(10)) {
      navigate(source + location.hash, { replace: true });
      return;
    }
    if (restored.current === location.key) return;
    const saved = sessionStorage.getItem(anchorKey);
    const [id, depth] = (location.hash.match(/^#(?:post|chart)-(\d+)$/)?.[1] || saved || '')
      .split(':')
      .map(Number);
    if (!id) {
      restored.current = location.key;
      return;
    }
    const target = document.getElementById('post-' + id);
    if (!target) {
      if (feed.hasNextPage && !feed.isFetching && !feed.isError && pages.length < (depth || 10))
        void feed.fetchNextPage();
      return;
    }
    restored.current = location.key;
    sessionStorage.removeItem(anchorKey);
    target.scrollIntoView({ block: 'center' });
    if (location.hash.startsWith('#chart-')) openChart(id);
  });
  useEffect(() => {
    setChart(undefined);
    setPublish(false);
  }, [source]);
  useEffect(
    () => () => {
      if (useTokenStore.getState().userId !== viewer) {
        for (const name of ['community-feed', 'stock-poll', 'prediction-batch', 'stock-prediction-poll'])
          qc.removeQueries({ queryKey: [name], type: 'inactive' });
      }
    },
    [viewer, qc],
  );
  if (mine && !viewer) return <Navigate to={login} replace />;
  const refresh = () => {
    void feed.refetch();
    for (const name of ['prediction-batch', 'community-reactions'])
      void qc.invalidateQueries({ queryKey: [name, viewer] });
  };
  const render = ({ content: c, score }: CommunityFeedItem) => {
    const id = c.id,
      type = c.content_type;
    const [label, color] = types[type] ?? ['动态', 'default'];
    const target =
      c.object_id && objects[type] && (type === 'strategy' || viewer === c.author_id)
        ? '/' + objects[type] + '/' + c.object_id
        : '';
    const detail = '/community/' + id + source.slice(10);
    const state = polls(id),
      item = state.item;
    const title = item ? item.name + '（' + item.code + '）· 未来 5 个交易日走势' : c.title;
    const summary = item ? item.reason : c.summary;
    const stock = type === 'stock_prediction',
      training = type === 'training';
    const canOpen = !!(item || chartTarget(c));
    const show = () => (canOpen ? openChart(id) : navigate(detail));
    const meta = c.formula?.rule_type;
    return (
      <article
        className="board-post"
        id={'post-' + id}
        key={id}
        data-post={id}
        onClickCapture={(e) => {
          if ((e.target as HTMLElement).closest('a,[data-nav]'))
            sessionStorage.setItem(anchorKey, id + ':' + pages.length);
        }}
        onClick={(e) => {
          if (
            e.currentTarget.contains(e.target as Node) &&
            !(e.target as HTMLElement).closest('button,a,.daily-vote,.post-actions,.ant-modal-root')
          ) {
            if (!canOpen) sessionStorage.setItem(anchorKey, id + ':' + pages.length);
            else e.currentTarget.querySelector('button')?.focus({ preventScroll: true });
            show();
          }
        }}
      >
        <div className="post-meta">
          <Tag color={color}>{label}</Tag>
          <strong>{c.author?.name || '社区用户'}</strong>
          {c.created_at > 0 && (
            <time>{item?.vote_date ?? dayjs.unix(c.created_at).format('YYYY-MM-DD HH:mm')}</time>
          )}
          {item && (
            <Tag color={item.author_direction === 'up' ? 'red' : 'green'}>
              作者{item.author_direction === 'up' ? '看涨' : '看跌'}
            </Tag>
          )}
          {meta && rules[meta] && <Tag color="cyan">{rules[meta]}</Tag>}
          {c.tags?.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
          {training &&
            summary
              .split('\n')
              .filter((v) => /^(区间|收益)[：:]/.test(v))
              .map((v) => <Tag key={v}>{v}</Tag>)}
          <span className="post-heat">热度 {score.toFixed(0)}</span>
        </div>
        <h3>{canOpen ? <button onClick={show}>{title}</button> : <Link to={detail}>{title}</Link>}</h3>
        {summary && (
          <div className={'post-summary ' + (type === 'formula' ? 'formula-preview' : '')}>
            {training
              ? summary
                  .split('\n')
                  .filter((v) => !/^(区间|收益|训练标的)[：:]/.test(v))
                  .join(' · ')
              : summary}
          </div>
        )}
        {item ? (
          <DailyVote item={item} postId={id} error={state.error} reload={state.reload} />
        ) : (
          stock &&
          (state.error ? (
            <Button size="small" onClick={state.reload}>
              投票读取失败，重试
            </Button>
          ) : (
            <span className="post-note">{state.loading ? '正在读取投票…' : '无法核实原投票'}</span>
          ))
        )}
        <div className="post-actions">
          <CommunityReactions compact content={c} query={reactions(id)} login={loginPath(detail)} />
          <Button
            data-nav
            aria-label="查看评论"
            size="small"
            type="text"
            icon={<CommentOutlined />}
            onClick={() => navigate(detail + '#comments')}
          >
            {c.comment_count}
          </Button>
          {target && <Link to={target}>查看关联详情</Link>}
          {canOpen && (
            <Button type="link" size="small" onClick={show}>
              看 K 线
            </Button>
          )}
          <Tools content={c} />
          <Link to={detail} className="post-detail">
            帖子详情
          </Link>
          {mine && viewer === c.author_id && <DeletePost viewer={viewer} post={c} />}
        </div>
      </article>
    );
  };
  return (
    <section className="community-board">
      <header>
        <div className="board-heading">
          <h2>
            <TeamOutlined /> {mine ? '我的发布' : '社区'}
          </h2>
          {mine ? (
            <Link to={path(boardOf(sessionStorage.getItem(backKey)))}>返回社区</Link>
          ) : (
            <Link to={path('all', true)} onClick={() => sessionStorage.setItem(backKey, board)}>
              我的发布
            </Link>
          )}
          <Button
            icon={<ReloadOutlined />}
            loading={feed.isFetching && !feed.isFetchingNextPage}
            onClick={refresh}
          >
            刷新
          </Button>
          {board === 'stock' ? (
            <Link to="/markets/stocks">去个股走势投票并分享</Link>
          ) : (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => (viewer ? setPublish(true) : navigate(login))}
            >
              发布内容
            </Button>
          )}
        </div>
        <nav aria-label="社区板块">
          {(Object.keys(boards) as Board[]).map((b) => (
            <Link key={b} to={path(b, mine)} aria-current={b === board ? 'page' : undefined}>
              {boards[b]}
            </Link>
          ))}
        </nav>
      </header>
      {feed.isPending ? <Skeleton active /> : rows.map(render)}
      {feed.isError ? (
        <Alert
          type="error"
          title="暂时无法加载社区内容"
          action={
            <Button onClick={() => (feed.isFetchNextPageError ? feed.fetchNextPage() : feed.refetch())}>
              重试
            </Button>
          }
        />
      ) : (
        feed.isSuccess &&
        !rows.length && (
          <Empty description={mine ? '暂无发布' : (board === 'all' ? '' : boards[board]) + '暂无公开内容'}>
            <Link to={path('all', mine)}>查看全部</Link>
          </Empty>
        )
      )}
      {feed.hasNextPage && !feed.isError && (
        <Button block loading={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>
          加载更多
        </Button>
      )}
      {viewer && (
        <CommunityPublishModal
          open={publish}
          initialTarget={presets[board]}
          onOpenChange={setPublish}
          onPublished={(id) => navigate('/community/' + id + source.slice(10))}
        />
      )}
      <Modal
        width={800}
        open={!!chartItem}
        title={chartItem?.name + '（' + chartItem?.code + '）'}
        destroyOnHidden
        footer={null}
        onCancel={closeChart}
      >
        {chartItem && <DailyChart key={chart} item={chartItem} />}
        {!current.item && <Button onClick={current.reload}>投票暂不可用，重新核对</Button>}
        {current.item && (
          <>
            <p>
              {current.item.vote_date} · 未来 5 个交易日 · 作者
              {current.item.author_direction === 'up' ? '看涨' : '看跌'}
            </p>
            {current.item.reason && (
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{current.item.reason}</p>
            )}
            <DailyVote
              dialog
              postId={chart}
              item={current.item}
              error={current.error}
              reload={current.reload}
            />
          </>
        )}
      </Modal>
    </section>
  );
}
