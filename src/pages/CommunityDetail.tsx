import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Empty,
  Input,
  List,
  Popconfirm,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  CommentOutlined,
  DeleteOutlined,
  HeartOutlined,
  LikeOutlined,
  UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { stockPredictionApi } from '@/api/marketDashboard';
import { communityApi } from '@/api/community';
import { ApiError } from '@/api/client';
import { stockQuotePath } from '@/utils/stocks';
import { safeAvatarUrl } from '@/utils/avatar';
import { useLoginPath } from '@/utils/loginRedirect';
import { useTokenStore } from '@/store/auth';
import type { CommunityContent } from '@/types';

const { Paragraph, Text, Title } = Typography;

const contentTypeMeta: Record<string, { label: string; color: string }> = {
  strategy: { label: '策略', color: 'green' },
  backtest: { label: '回测', color: 'blue' },
  portfolio: { label: '组合', color: 'purple' },
  formula: { label: '公式', color: 'cyan' },
  training: { label: '训练', color: 'gold' },
  prediction: { label: '行情模型', color: 'default' },
  stock_prediction: { label: '个股预测', color: 'geekblue' },
  post: { label: '动态', color: 'default' },
};

function typeMeta(type: string) {
  return contentTypeMeta[type] ?? { label: type || '内容', color: 'default' };
}

function objectPath(content: CommunityContent) {
  if (!content.object_id) return '';
  if (content.content_type === 'strategy') return `/strategies/${content.object_id}`;
  if (content.content_type === 'backtest') return `/backtests/${content.object_id}`;
  if (content.content_type === 'portfolio') return `/portfolios/${content.object_id}`;
  if (content.content_type === 'training') return `/trainings/records/${content.object_id}`;
  return '';
}

export default function CommunityDetail() {
  const { id } = useParams<{ id: string }>();
  const contentId = Number(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const meId = useTokenStore((state) => state.userId);
  const login = useLoginPath();
  const { hash } = useLocation();
  const commentsSection = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState('');

  const contentQuery = useQuery({
    queryKey: ['community-content', contentId],
    queryFn: () => communityApi.getContent(contentId),
    enabled: !!contentId,
  });

  const forecastId = contentQuery.data?.content_type === 'prediction' ? contentQuery.data.object_id : 0;
  const forecastQuery = useQuery({
    queryKey: ['stock-forecast-snapshot', forecastId],
    queryFn: () => stockPredictionApi.legacySnapshot(forecastId),
    enabled: !!forecastId,
    staleTime: Infinity,
    retry: false,
  });

  const commentsQuery = useInfiniteQuery({
    queryKey: ['community-comments', contentId],
    initialPageParam: '',
    queryFn: ({ pageParam }) => communityApi.listComments(contentId, { limit: 30, cursor: pageParam || undefined }),
    getNextPageParam: (lastPage) => (lastPage.cursor?.has_more ? lastPage.cursor.next_cursor : undefined),
    enabled: !!contentQuery.data,
  });

  const hasContent = !!contentQuery.data;
  useEffect(() => {
    if (hasContent && hash === '#comments') commentsSection.current?.scrollIntoView({ block: 'start' });
  }, [hasContent, hash]);

  const comments = useMemo(
    () => commentsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [commentsQuery.data],
  );

  const actionMutation = useMutation({
    mutationFn: (action: 'like' | 'favorite') =>
      action === 'like' ? communityApi.like(contentId) : communityApi.favorite(contentId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['community-content', contentId] });
      qc.invalidateQueries({ queryKey: ['community-feed'] });
    },
    onError: (e) => message.error(e instanceof ApiError ? e.message : '操作失败'),
  });

  const commentMutation = useMutation({
    mutationFn: () => communityApi.createComment(contentId, { body }),
    onSuccess: () => {
      message.success('评论已发布');
      setBody('');
      qc.invalidateQueries({ queryKey: ['community-content', contentId] });
      qc.invalidateQueries({ queryKey: ['community-comments', contentId] });
    },
    onError: (e) => message.error(e instanceof ApiError ? e.message : '评论失败'),
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId: number) => communityApi.deleteComment(commentId),
    onSuccess: () => {
      message.success('评论已删除');
      qc.invalidateQueries({ queryKey: ['community-content', contentId] });
      qc.invalidateQueries({ queryKey: ['community-comments', contentId] });
    },
    onError: (e) => message.error(e instanceof ApiError ? e.message : '删除失败'),
  });

  if (contentQuery.isLoading) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (contentQuery.error instanceof ApiError && [403, 404].includes(contentQuery.error.status)) {
    return <Empty description="内容不存在或未公开" />;
  }
  if (contentQuery.isError) return <Alert type="error" showIcon title="社区内容加载失败" action={<Button onClick={() => contentQuery.refetch()}>重试</Button>} />;
  if (!contentQuery.data) return <Empty description="内容不存在" />;

  const content = contentQuery.data;
  const meta = typeMeta(content.content_type);
  const prediction = forecastQuery.data;
  const stockPath = content.content_type === 'stock_prediction'
    ? stockQuotePath(String(content.object_id % 1_000_000).padStart(6, '0'))
    : prediction?.status === 'ready' ? stockQuotePath(prediction.code, prediction.as_of) : '';
  const target = content.content_type === 'strategy' || meId === content.author_id ? objectPath(content) : '';

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/community')} style={{ color: '#8b949e' }}>
        返回社区
      </Button>

      <Card>
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
          <Space style={{ justifyContent: 'space-between', width: '100%' }} align="start">
            <Space size={8} wrap>
              <Tag bordered={false} color={meta.color}>{meta.label}</Tag>
              <Text type="secondary">用户 #{content.author_id}</Text>
              <Text type="secondary">{dayjs.unix(content.created_at).format('YYYY-MM-DD HH:mm')}</Text>
              {target && <Tag bordered={false}>关联 #{content.object_id}</Tag>}
            </Space>
            {stockPath && <Button onClick={() => navigate(stockPath)}>查看个股行情</Button>}
            {target && <Button onClick={() => navigate(target)}>查看关联详情</Button>}
          </Space>

          <div>
            <Title level={3} style={{ marginTop: 0 }}>{content.title}</Title>
            <Paragraph style={{ whiteSpace: 'pre-wrap', fontSize: 15 }}>
              {content.summary || '暂无摘要'}
            </Paragraph>
          </div>

          <Space wrap>
            <Button
              icon={<LikeOutlined />}
              loading={actionMutation.isPending}
              onClick={() => meId ? actionMutation.mutate('like') : navigate(login)}
            >
              {meId ? '点赞' : '登录后点赞'} {content.like_count}
            </Button>
            <Button
              icon={<HeartOutlined />}
              loading={actionMutation.isPending}
              onClick={() => meId ? actionMutation.mutate('favorite') : navigate(login)}
            >
              {meId ? '收藏' : '登录后收藏'} {content.favorite_count}
            </Button>
            <Button icon={<CommentOutlined />} onClick={() => commentsSection.current?.scrollIntoView({ block: 'start' })}>评论 {content.comment_count}</Button>
          </Space>
        </Space>
      </Card>

      <div id="comments" ref={commentsSection}>
      <Card title="评论区">
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {meId ? <>
          <Input.TextArea
            rows={4}
            value={body}
            maxLength={1000}
            showCount
            aria-label="评论内容"
            placeholder="写下你的评论"
            onChange={(event) => setBody(event.target.value)}
          />
          <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
            <Button
              type="primary"
              disabled={!body.trim()}
              loading={commentMutation.isPending}
              onClick={() => commentMutation.mutate()}
            >
              发布评论
            </Button>
          </Space>
          </> : <Button onClick={() => navigate(login)}>登录后评论</Button>}

          {commentsQuery.isError ? <Alert type="error" showIcon title="评论加载失败" action={<Button onClick={() => commentsQuery.refetch()}>重试</Button>} /> : <List
            loading={commentsQuery.isLoading}
            dataSource={comments}
            locale={{ emptyText: <Empty description="暂无评论" /> }}
            renderItem={(comment) => (
              <List.Item
                actions={[
                  meId === comment.user_id ? (
                    <Popconfirm
                      key="delete"
                      title="删除这条评论？"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => deleteMutation.mutate(comment.id)}
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Popconfirm>
                  ) : null,
                ].filter(Boolean)}
              >
                <List.Item.Meta
                  avatar={<Avatar size={36} src={safeAvatarUrl(comment.author?.avatar)} icon={<UserOutlined />} />}
                  title={
                    <Space size={8} wrap>
                      <Text>{comment.author?.name || `用户 #${comment.user_id}`}</Text>
                      <Text type="secondary">{dayjs.unix(comment.created_at).format('YYYY-MM-DD HH:mm')}</Text>
                    </Space>
                  }
                  description={<Paragraph style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>{comment.body}</Paragraph>}
                />
              </List.Item>
            )}
          />}
          {commentsQuery.hasNextPage && (
            <Button block loading={commentsQuery.isFetchingNextPage} onClick={() => commentsQuery.fetchNextPage()}>
              加载更多评论
            </Button>
          )}
        </Space>
      </Card>
      </div>
    </Space>
  );
}
