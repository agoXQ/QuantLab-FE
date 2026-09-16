import { apiClient } from './client';
import type { CommunityComment, CommunityContent, CommunityFeedItem, CommunityProfile, Cursor, Page } from '@/types';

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

export const communityApi = {
  createContent: (data: { content_type: string; object_id?: number; title: string; summary?: string }) =>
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
  like: (id: number) => apiClient.post(`/community/contents/${id}/likes`).then((r) => r.data),
  unlike: (id: number) => apiClient.delete(`/community/contents/${id}/likes`).then((r) => r.data),
  favorite: (id: number) => apiClient.post(`/community/contents/${id}/favorites`).then((r) => r.data),
  unfavorite: (id: number) => apiClient.delete(`/community/contents/${id}/favorites`).then((r) => r.data),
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
