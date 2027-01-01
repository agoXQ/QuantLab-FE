import { uniqueKey } from '../hub';
import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal, Button, Card, Col, Row, Space, Typography, Skeleton, Tag } from 'antd';
import { Link } from 'react-router-dom';
import { backtestApi } from '@/api/backtest';
import { strategyApi } from '@/api/strategy';
import RouteButton from '@/components/RouteButton';
import { listDrafts } from '../editor/draftDb';
import { recent, running, tasks, type Summary } from './project';
import { jobLabel } from '../shared/backtestLabels';
import '../shared/research.css';

const BacktestCreate = lazy(() => import('@/pages/BacktestCreate'));
function DraftRow({ row, primary }: { row: Summary; primary: boolean }) {
  const date = new Date(row.updatedAt).toLocaleString('zh-CN', { hour12: false });
  return (
    <article className="study-row">
      <div>
        <strong>{row.title || '未命名策略'}</strong>
        <small>本机草稿 · {date}</small>
      </div>
      <RouteButton
        type={primary ? 'primary' : 'default'}
        to={
          (row.strategyId ? '/strategies/' + row.strategyId + '/edit' : '/strategies/new') +
          '?draft=' +
          row.draftId
        }
      >
        继续编辑
      </RouteButton>
    </article>
  );
}
export function PersonalResearch({ uid }: { uid: number }) {
  const [selected, selectStrategy] = useState<number | null>(null);
  const [blankPath] = useState(() => '/strategies/new?blank=' + uniqueKey());
  const drafts = useQuery({
    queryKey: ['research', uid, 'drafts'],
    queryFn: async () =>
      (await listDrafts(uid)).map(({ fields, draftId, updatedAt, strategyId }) => ({
        title: fields.title,
        draftId,
        updatedAt,
        strategyId,
      })),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
  });
  const mine = useQuery({
    queryKey: ['research', uid, 'mine'],
    queryFn: () => strategyApi.list({ author_id: uid, limit: 50 }),
    refetchOnMount: 'always',
  });
  const jobs = useQuery({
    queryKey: ['research', uid, 'jobs'],
    queryFn: () => backtestApi.list({ limit: 100 }),
    refetchInterval: (q) => (q.state.data?.items?.some(running) ? 15000 : false),
  });
  const rows = recent(
    drafts.data ?? [],
    (mine.data?.items ?? []).filter((x) => x.author_id === uid && x.status !== 3),
  );
  const history = tasks((jobs.data?.items ?? []).filter((j) => j.user_id === uid));
  const starter = !rows.length && !history.length && drafts.isSuccess && mine.isSuccess && jobs.isSuccess;
  return (
    <>
      <div className="study-row">
        <h2 style={{ margin: 0 }}>工作台</h2>
        <Space wrap>
          <RouteButton to="/formulas/screener">公式选股</RouteButton>
          <RouteButton type={rows[0]?.drafts.length || starter ? 'default' : 'primary'} to={blankPath}>
            新建策略
          </RouteButton>
        </Space>
      </div>
      <Modal open={selected !== null} title="策略回测" width={880} footer={null} onCancel={() => selectStrategy(null)}>
        {selected !== null && <Suspense fallback={<Skeleton active />}>
          <BacktestCreate key={selected} strategyId={selected} />
        </Suspense>}
      </Modal>
      <Row className="panel-pair" gutter={[16, 16]}>
        <Col xs={24} md={14}>
          <Card title="继续研究" className="resume-card">
            {rows.map(({ key, drafts, strategy }, i) =>
              strategy ? (
                <article key={key} className="study-row">
                  <div>
                    <strong>{strategy.title}</strong>
                    <small>服务器 · {new Date(strategy.updated_at * 1000).toLocaleString()}</small>
                  </div>
                  <Space wrap>
                    <RouteButton to={'/strategies/' + strategy.id + '/edit'}>编辑策略</RouteButton>
                    <Button onClick={() => selectStrategy(strategy.id)}>回测策略</Button>
                  </Space>
                </article>
              ) : (
                <div key={key}>
                  <DraftRow row={drafts[0]} primary={i === 0} />
                  {drafts.length > 1 && (
                    <details>
                      <summary>其他副本（{drafts.length - 1}）</summary>
                      {drafts.slice(1).map((d) => (
                        <DraftRow key={d.draftId} row={d} primary={false} />
                      ))}
                    </details>
                  )}
                </div>
              ),
            )}
            {starter && (
              <Space direction="vertical">
                <strong>从一个选股条件开始</strong>
                <span>先看看示例公式，确认范围后再运行。</span>
                <Space wrap>
                  <RouteButton type="primary" to="/formulas/screener?example=1">
                    用示例试一次选股
                  </RouteButton>
                  <RouteButton to={blankPath}>从空白策略开始</RouteButton>
                </Space>
              </Space>
            )}
            {!rows.length && (drafts.isPending || mine.isPending) ? (
              <Skeleton active paragraph={{ rows: 1 }} />
            ) : null}
            {!rows.length && !starter && drafts.isSuccess && mine.isSuccess && <span>暂时没有可继续的策略</span>}
            {drafts.isError && <Button onClick={() => drafts.refetch()}>重新读取本机草稿</Button>}
            {mine.isError && <Button onClick={() => mine.refetch()}>重试个人策略</Button>}
          </Card>
        </Col>
        <Col xs={24} md={10}>
          <Card title="我的回测" extra={<Link to="/backtests">全部回测</Link>}>
            {jobs.isError ? (
              <Button onClick={() => jobs.refetch()}>重试我的回测</Button>
            ) : jobs.isPending ? (
              <Skeleton active paragraph={{ rows: 2 }} />
            ) : history.length ? (
              history.map((j) => (
                <Link key={j.id} className="study-row" to={'/backtests/' + j.id}>
                  <div>
                    {j.name || '策略 #' + j.strategy_id}
                    <small>
                      {j.start_date} → {j.end_date}
                    </small>
                  </div>
                  <Tag color={running(j) ? 'blue' : j.status === 'FAILED' ? 'red' : 'default'}>
                    {jobLabel(j.status)} ·{' '}
                    {j.status === 'FAILED'
                      ? '看原因'
                      : ['SUCCESS', 'COMPLETED'].includes(j.status)
                        ? '看报告'
                        : '看详情'}
                  </Tag>
                </Link>
              ))
            ) : (
              <Space direction="vertical">
                <span>还没有回测记录</span>
                <RouteButton to="/learn/backtest">查看示例回测</RouteButton>
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </>
  );
}
