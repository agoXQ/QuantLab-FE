import { useState } from 'react';
import { ArrowDownOutlined, ArrowUpOutlined, SendOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Input, Modal, Skeleton } from 'antd';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { type PredictionDirection, stockPredictionApi } from '@/api/marketDashboard';
import { useTokenStore } from '@/store/auth';
import { loginPath } from '@/utils/loginRedirect';

const modalHash = '#stock-prediction';
const labels = { up: '看涨', down: '看跌' };

function VoteResults({ direction, up, down }: { direction: PredictionDirection; up: number; down: number }) {
  const total = up + down;
  const upPct = Math.round(1000 * up / total) / 10;
  const downPct = (100 - upPct).toFixed(1);
  return (
    <div className="stock-prediction-results" role="status">
      <p>你已投票 <strong>{labels[direction]}</strong> · 共 {total} 票</p>
      <div className="stock-prediction-tally">
        <span>看涨 <strong>{upPct.toFixed(1)}%</strong> <small>（{up} 票）</small></span>
        <span>看跌 <strong>{downPct}%</strong> <small>（{down} 票）</small></span>
      </div>
      <div className="stock-prediction-bar" aria-hidden="true"><span style={{ width: `${upPct}%` }} /></div>
    </div>
  );
}

function Poll({ code, userId, onClose }: { code: string; userId: number; onClose: () => void }) {
  const qc = useQueryClient();
  const pollKey = ['stock-prediction-poll', code, userId];
  const poll = useQuery({
    queryKey: pollKey,
    queryFn: () => stockPredictionApi.poll(code),
    retry: false,
    refetchInterval: 30_000,
  });
  const vote = useMutation({
    mutationFn: (direction: PredictionDirection) => stockPredictionApi.vote(code, direction),
    onMutate: () => qc.cancelQueries({ queryKey: pollKey }),
    onSuccess: (result) => qc.setQueryData(pollKey, result),
  });
  const share = useMutation({
    mutationFn: ({ date, reason }: { date: string; reason: string }) => stockPredictionApi.share(code, date, reason),
    onSuccess: ({ content_id }, { date }) => {
      qc.setQueryData(['stock-prediction-post', code, userId, date], content_id);
      void qc.invalidateQueries({ queryKey: ['community-feed'] });
    },
    onError: () => { void poll.refetch(); },
  });
  const [reason, setReason] = useState('');
  const data = poll.data;
  if (!data) {
    return poll.isError
      ? <Alert type="error" showIcon title="投票暂不可用" action={<Button onClick={() => poll.refetch()}>重试</Button>} />
      : <Skeleton active paragraph={{ rows: 2 }} />;
  }
  const published = qc.getQueryData<number>(['stock-prediction-post', code, userId, data.vote_date]);
  return (
    <div className="stock-prediction-dialog">
      <p className="stock-prediction-meta">{data.vote_date} · 北京时间 · 每只股票每天一票</p>
      {data.direction ? <>
        <VoteResults direction={data.direction} up={data.up} down={data.down} />
        <div className="stock-prediction-share">
          {published ? <Link to={`/community/${published}`}>已分享 · 查看社区帖子</Link> : <>
            <details>
              <summary>添加预测理由（选填）</summary>
              <Input.TextArea aria-label="预测理由" value={reason} onChange={(event) => setReason(event.target.value)}
                maxLength={400} showCount rows={3} placeholder="写下你看涨或看跌的理由" />
            </details>
            <div className="stock-prediction-share-actions">
              <Button type="primary" icon={<SendOutlined />} loading={share.isPending}
                onClick={() => share.mutate({ date: data.vote_date, reason })}>分享到社区</Button>
              <Button type="text" disabled={share.isPending} onClick={onClose}>暂不分享</Button>
            </div>
            {share.isError && <Alert type="error" showIcon title="分享未完成，请重试。" />}
          </>}
        </div>
      </> : <>
        <div className="stock-prediction-choices" role="group" aria-label="投票方向">
          <Button size="large" className="vote-up" icon={<ArrowUpOutlined />} disabled={vote.isPending}
            onClick={() => vote.mutate('up')}>看涨</Button>
          <Button size="large" className="vote-down" icon={<ArrowDownOutlined />} disabled={vote.isPending}
            onClick={() => vote.mutate('down')}>看跌</Button>
        </div>
        {vote.isError && <Alert type="error" showIcon title="投票未完成，可以重试。" />}
        <p className="stock-prediction-meta" role="status">{vote.isPending ? '正在提交投票…' : '投票后即可查看看涨和看跌的比例。'}</p>
      </>}
    </div>
  );
}

export default function StockPrediction({ code, name, present = button => button }: {
  code: string; name: string; present?: (button: React.ReactElement) => React.ReactNode;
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
        {open && (userId ? <Poll key={userId} code={code} userId={userId} onClose={close} /> : (
          <div className="stock-prediction-dialog">
            <p className="stock-prediction-meta">登录后可投票。每只股票每天一票。</p>
            <Button type="primary" onClick={() => navigate(loginPath(returnPath + modalHash))}>登录后投票</Button>
          </div>
        ))}
      </Modal>
    </>
  );
}
