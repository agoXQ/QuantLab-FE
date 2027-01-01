import { apiClient } from './client';
import type { CommunityComment, CommunityContent, CommunityFeedItem, CommunityProfile, Cursor, Page } from '@/types';
import { useTokenStore } from '@/store/auth';

export type Reaction =
  | { content_id: number; available: false }
  | { content_id: number; available: true; liked: boolean; favorited: boolean; like_count: number; favorite_count: number };

function parseReactions(ids: number[], items: Reaction[]) {
  const remaining = new Set(ids);
  if (!Array.isArray(items) || items.length !== ids.length) throw new Error('互动状态不完整');
  for (const item of items) {
    if (!remaining.delete(item?.content_id) || typeof item.available !== 'boolean') throw new Error('互动状态异常');
    if (item.available && (
      typeof item.liked !== 'boolean' || typeof item.favorited !== 'boolean' ||
      !Number.isSafeInteger(item.like_count) || item.like_count < 0 ||
      !Number.isSafeInteger(item.favorite_count) || item.favorite_count < 0
    )) throw new Error('互动状态异常');
  }
  return items;
}

// The existing token renewal interceptor reuses the same request signal on a 401 retry.
export async function asViewer<T>(viewer: number | null, send: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal) {
  const session = new AbortController();
  const signal = parent ? AbortSignal.any([parent, session.signal]) : session.signal;
  const unsubscribe = useTokenStore.subscribe(({ userId }) => {
    if (userId !== viewer) session.abort();
  });
  try {
    if (useTokenStore.getState().userId !== viewer) session.abort();
    signal.throwIfAborted();
    const result = await send(signal);
    signal.throwIfAborted();
    return result;
  } finally {
    unsubscribe();
  }
}

type AxiosWithMeta<T> = {
  data: T;
  meta?: Cursor;
};

function withCursor<T>(resp: AxiosWithMeta<{ items?: T[] }>): Page<T> {
  if (!resp.data || !Array.isArray(resp.data.items)) {
    throw new Error('社区数据格式异常，请刷新重试');
  }
  return {
    items: resp.data.items,
    cursor: resp.meta,
  };
}

function finiteNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeContent(content?: Partial<CommunityContent>): CommunityContent {
  return {
    id: finiteNumber(content?.id),
    author: content?.author,
    tags: content?.tags ?? [],
    formula: content?.formula,
    content_type: typeof content?.content_type === 'string' ? content.content_type : 'post',
    object_id: finiteNumber(content?.object_id),
    author_id: finiteNumber(content?.author_id),
    title: typeof content?.title === 'string' ? content.title : '',
    summary: typeof content?.summary === 'string' ? content.summary : '',
    visibility: finiteNumber(content?.visibility, 2),
    status: finiteNumber(content?.status, 2),
    like_count: finiteNumber(content?.like_count),
    favorite_count: finiteNumber(content?.favorite_count),
    comment_count: finiteNumber(content?.comment_count),
    view_count: finiteNumber(content?.view_count),
    created_at: finiteNumber(content?.created_at),
  };
}

function normalizeFeedItem(item: CommunityFeedItem): CommunityFeedItem {
  const content = normalizeContent(item.content);
  return {
    content,
    score: finiteNumber(item.score),
    created_at: finiteNumber(item.created_at ?? content.created_at),
  };
}

export type FormulaSource = {content_id:number; name:string; expression:string; formula_profile:'quantlab_v1'|'tdx_daily_v1'; rule_type:string; revision:string; can_screen:boolean; can_train:boolean};
export type FormulaRef = Pick<FormulaSource,'expression'|'rule_type'|'formula_profile'> & {kind:'inline'|'library'};
export const communityApi = {
  boards: (viewer:number|null, params:{scope:string;board:string;limit:number;cursor?:string}, parent:AbortSignal) =>
    asViewer(viewer, async signal=>{
      const res=await apiClient.get<{items:CommunityFeedItem[]}>('/community/boards/feed',{params,signal});
      const page=withCursor<CommunityFeedItem>(res);
      if(params.scope==='mine'&&page.items.some(row=>row.content.author_id!==viewer)) throw new Error('作者身份不匹配');
      return {...page,items:page.items.map(normalizeFeedItem)};
    },parent),
  remove: (viewer:number,id:number)=>asViewer(viewer,signal=>apiClient.delete(`/community/contents/${id}`,{signal})),
  deletionState: (viewer:number,id:number)=>asViewer(viewer,async signal=>{
    const {data}=await apiClient.get<{deleted:boolean;content_id:number}>(`/community/contents/${id}/deletion-state`,{signal});
    if(data.content_id!==id||typeof data.deleted!=='boolean')throw new Error('删除状态未知');
    return data.deleted;
  }),
  source: (viewer:number,id:number,signal?:AbortSignal)=>asViewer(viewer,async s=>{
    const {data}=await apiClient.get<FormulaSource>(`/community/contents/${id}/formula-source`,{signal:s});
    if(data.content_id!==id||!data.expression||!data.revision||data.rule_type!=='stock_select'||!['quantlab_v1','tdx_daily_v1'].includes(data.formula_profile))throw new Error('请重新核对公式来源');
    return data;
  },signal),
  createContent: (data: { content_type: string; object_id?: number; title: string; summary?: string; tags?:string[]; formula_source?:FormulaRef }) =>
    apiClient.post<{ content_id: number }>('/community/contents', data).then((r) => r.data.content_id),
  getContent: (id: number) =>
    apiClient.get<{ content: CommunityContent }>(`/community/contents/${id}`).then((r) => normalizeContent(r.data.content)),
  getFeed: (params?: { limit?: number; cursor?: string }) =>
    apiClient
      .get<{ items?: CommunityFeedItem[] }>('/community/feed', { params })
      .then((r) => {
        const page = withCursor<CommunityFeedItem>(r as AxiosWithMeta<{ items?: CommunityFeedItem[] }>);
        return { ...page, items: page.items.map(normalizeFeedItem) };
      }),
  reactions: (viewer: number, ids: number[], signal: AbortSignal) =>
    asViewer(viewer, async (requestSignal) => {
      const response = await apiClient.get<{ items: Reaction[] }>('/community/reactions', {
        params: { ids: ids.join(',') }, signal: requestSignal,
      });
      return parseReactions(ids, response.data.items);
    }, signal),
  like: (id: number, viewer: number) => asViewer(viewer, signal => apiClient.post(`/community/contents/${id}/likes`, undefined, { signal })),
  unlike: (id: number, viewer: number) => asViewer(viewer, signal => apiClient.delete(`/community/contents/${id}/likes`, { signal })),
  favorite: (id: number, viewer: number) => asViewer(viewer, signal => apiClient.post(`/community/contents/${id}/favorites`, undefined, { signal })),
  unfavorite: (id: number, viewer: number) => asViewer(viewer, signal => apiClient.delete(`/community/contents/${id}/favorites`, { signal })),
  createComment: (contentId: number, data: { parent_id?: number; body: string }) =>
    apiClient.post<{ comment_id: number }>(`/community/contents/${contentId}/comments`, data).then((r) => r.data.comment_id),
  listComments: (contentId: number, params?: { limit?: number; cursor?: string }) =>
    apiClient
      .get<{ items?: CommunityComment[] }>(`/community/contents/${contentId}/comments`, { params })
      .then((r) => withCursor<CommunityComment>(r as AxiosWithMeta<{ items?: CommunityComment[] }>)),
  deleteComment: (id: number) => apiClient.delete(`/community/comments/${id}`).then((r) => r.data),
  getProfile: (userId: number) =>
    apiClient.get<{ profile: CommunityProfile }>(`/community/users/${userId}/profile`).then((r) => r.data.profile),
  listUserContents: (userId: number, params?: { limit?: number; cursor?: string }) =>
    apiClient
      .get<{ items?: CommunityContent[] }>(`/community/users/${userId}/contents`, { params })
      .then((r) => {
        const page = withCursor<CommunityContent>(r as AxiosWithMeta<{ items?: CommunityContent[] }>);
        return { ...page, items: page.items.map(normalizeContent) };
      }),
};
