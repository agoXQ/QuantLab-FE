import { useState } from 'react';
import { DailyVote, acceptPoll } from './DailyVote';
import { asViewer } from '@/api/community';
import { SendOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Input, Modal, Skeleton } from 'antd';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { stockPredictionApi } from '@/api/marketDashboard';
import { useTokenStore } from '@/store/auth';
import { loginPath } from '@/utils/loginRedirect';

const modalHash = '#stock-prediction';
function Poll({ code, userId, onClose }: { code: string; userId: number; onClose: () => void }) {
  const qc = useQueryClient();
  const pollKey = ['stock-prediction-poll', code, userId];
  const poll = useQuery({
    queryKey: pollKey,
    queryFn: async ({ signal }) => {
      const data = await asViewer(userId, (s) => stockPredictionApi.poll(code, s), signal);
      signal.throwIfAborted();
      acceptPoll(qc, userId, data);
      return data;
    },
    retry: false,
    refetchInterval: 30_000,
  });
  const share = useMutation({
    mutationFn: ({ date, reason }: { date: string; reason: string }) =>
      asViewer(userId, (signal) => stockPredictionApi.share(code, date, reason, signal)),
    onSuccess: ({ content_id }, { date }) => {
      if (useTokenStore.getState().userId !== userId || date !== poll.data?.vote_date) return;
      qc.setQueryData(pollKey, { ...poll.data, share_state: 'published', content_id });
      void qc.invalidateQueries({ queryKey: ['community-feed'] });
    },
    onError: () => {
      void poll.refetch();
    },
  });
  const [reason, setReason] = useState('');
  const data = poll.data;
  if (!data) {
    return poll.isError ? (
      <Alert
        type="error"
        showIcon
        title="投票暂不可用"
        action={<Button onClick={() => poll.refetch()}>重试</Button>}
      />
    ) : (
      <Skeleton active paragraph={{ rows: 2 }} />
    );
  }
  const published = data.share_state === 'published' && data.content_id;
  return (
    <div className="stock-prediction-dialog">
      <p className="stock-prediction-meta">{data.vote_date} · 北京时间 · 每只股票每天一票</p>
      <DailyVote key={data.vote_date} item={data} error={poll.isError} reload={poll.refetch} />
      {data.poll.mine && data.poll.state === 'open' && (
        <div className="stock-prediction-share">
          {data.share_state === 'removed' ? (
            <span>分享已删除</span>
          ) : poll.isError || poll.isFetching || !data.share_state ? (
            <Button onClick={() => poll.refetch()}>核对分享状态</Button>
          ) : published ? (
            <Link to={`/community/${published}`}>已分享 · 查看社区帖子</Link>
          ) : (
            <>
              <details>
                <summary>添加预测理由（选填）</summary>
                <Input.TextArea
                  aria-label="预测理由"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={400}
                  showCount
                  rows={3}
                  placeholder="写下你看涨或看跌的理由"
                />
              </details>
              <div className="stock-prediction-share-actions">
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={share.isPending}
                  onClick={() => share.mutate({ date: data.vote_date, reason })}
                >
                  分享到社区
                </Button>
                <Button type="text" disabled={share.isPending} onClick={onClose}>
                  暂不分享
                </Button>
              </div>
              {share.isError && <Alert type="error" showIcon title="分享未完成，请重试。" />}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function StockPrediction({
  code,
  name,
  present = (button) => button,
}: {
  code: string;
  name: string;
  present?: (button: React.ReactElement) => React.ReactNode;
}) {
  const userId = useTokenStore((state) => state.userId);
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(location.hash === modalHash);
  const returnPath = location.pathname + location.search;
  const close = () => {
    setOpen(false);
    if (location.hash === modalHash) navigate(returnPath, { replace: true, state: location.state });
  };

  return (
    <>
      {present(<Button onClick={() => setOpen(true)}>预测走势</Button>)}
      <Modal open={open} onCancel={close} title={`${name}（${code}）走势投票`} footer={null} destroyOnHidden>
        <p className="stock-prediction-question">你怎么看未来 5 个交易日的走势？</p>
        {open &&
          (userId ? (
            <Poll key={userId + ':' + code} code={code} userId={userId} onClose={close} />
          ) : (
            <div className="stock-prediction-dialog">
              <p className="stock-prediction-meta">登录后可投票。每只股票每天一票。</p>
              <Button type="primary" onClick={() => navigate(loginPath(returnPath + modalHash))}>
                登录后投票
              </Button>
            </div>
          ))}
      </Modal>
    </>
  );
}
