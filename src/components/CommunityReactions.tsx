import { App, Button } from 'antd';
import { HeartFilled, HeartOutlined, LikeFilled, LikeOutlined } from '@ant-design/icons';
import { useIsMutating, useMutation, useQueries, useQueryClient, type Query, type UseQueryResult } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '@/api/client';
import { communityApi, type Reaction } from '@/api/community';
import { useTokenStore } from '@/store/auth';
import type { CommunityContent } from '@/types';

const root = 'community-reactions';

export function useReactionPages(pages: number[][]) {
  const viewer = useTokenStore((state) => state.userId);
  const batches = pages.filter(ids => ids.length > 0).map(ids => [...new Set(ids)]);
  const queries = useQueries({
    queries: viewer ? batches.map(ids => ({
      queryKey: [root, viewer, ids],
      queryFn: ({ signal }: { signal: AbortSignal }) => communityApi.reactions(viewer, ids, signal),
      retry: false,
      networkMode: 'always' as const,
    })) : [],
  });
  return (id: number) => queries[batches.findIndex(ids => ids.includes(id))];
}

interface Props {
  content: CommunityContent;
  query: UseQueryResult<Reaction[]> | undefined;
  login: string;
  compact?: boolean;
}

export default function CommunityReactions({ content, query, login, compact }: Props) {
  const { id } = content;
  const viewer = useTokenStore(state => state.userId);
  const navigate = useNavigate();
  const { message } = App.useApp();
  const client = useQueryClient();
  const mutationKey = [root, viewer, id];
  const pending = useIsMutating({ mutationKey }) > 0;
  const entry = query?.data?.find(item => item.content_id === id);
  const state = entry?.available ? entry : undefined;
  const filter = {
    queryKey: [root, viewer],
    predicate: ({ queryKey }: Query) => Array.isArray(queryKey[2]) && queryKey[2].includes(id),
  };

  const mutation = useMutation({
    mutationKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (action: 'like' | 'unlike' | 'favorite' | 'unfavorite') => {
      if (!viewer) return;
      await client.cancelQueries(filter);
      await communityApi[action](id, viewer);
    },
    onSettled: async (_, error) => {
      if (useTokenStore.getState().userId !== viewer) return;
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 401) {
        message.warning('请重新登录');
        navigate(login);
        return;
      }
      if (status === 403 || status === 404) {
        client.setQueriesData<Reaction[]>(filter, items => items?.map(item =>
          item.content_id === id ? { content_id: id, available: false } : item,
        ));
        void client.invalidateQueries({ queryKey: ['community-feed'] });
        void client.invalidateQueries({ queryKey: ['community-content', id] });
        return;
      }
      if (status >= 400 && status < 500 && status !== 408) {
        message.error('操作未完成，请重试');
        return;
      }
      if (error) message.warning('操作结果尚未确认，正在核对');
      await client.invalidateQueries(filter);
    },
  });

  if (viewer && query?.error instanceof ApiError && query.error.status === 401) {
    return <Button size="small" onClick={event => { event.stopPropagation(); navigate(login); }}>请重新登录</Button>;
  }
  if (viewer && entry?.available === false) return <span>内容不存在或未公开</span>;
  const disabled = !!viewer && (pending || !state || query?.isFetching || query?.isError);
  const button = (kind: 'like' | 'favorite', active: boolean | undefined, count: number) => {
    const like = kind === 'like';
    const name = (!viewer ? '登录后' : active ? '取消' : '') + (like ? '点赞' : '收藏');
    const icon = like ? (active ? <LikeFilled /> : <LikeOutlined />) : (active ? <HeartFilled /> : <HeartOutlined />);
    return (
      <Button
        type={compact ? 'text' : 'default'}
        size={compact ? 'small' : 'middle'}
        icon={icon}
        aria-label={name}
        aria-pressed={active}
        disabled={disabled}
        onClick={event => {
          event.stopPropagation();
          if (!viewer) return navigate(login);
          if (!disabled && !client.isMutating({ mutationKey })) {
            mutation.mutate(active ? (like ? 'unlike' : 'unfavorite') : kind);
          }
        }}
      >
        {!compact && name} {count}
      </Button>
    );
  };

  return (
    <>
      {button('like', state?.liked, state?.like_count ?? content.like_count)}
      {button('favorite', state?.favorited, state?.favorite_count ?? content.favorite_count)}
      {viewer && (pending || query?.isFetching) ? <span role="status">核对中…</span> :
        viewer && query?.isError && (
          <Button size="small" type="link" onClick={event => {
            event.stopPropagation();
            void query.refetch();
          }}>状态未知，重新核对</Button>
        )}
    </>
  );
}
