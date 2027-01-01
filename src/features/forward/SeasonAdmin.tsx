import { useState } from 'react';
import { Alert, Button, Card, Modal } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';
import { type Schedule, type Season, send, token } from './api';
import './forward.css';

type Draft = { title: string; start_date: string; end_date: string };
type Preview = Draft & { deadline: string; capital: string; rules: string; digest: string };
type Attempt = { key: string; body: Draft & { digest: string } };
const empty: Draft = { title: '', start_date: '', end_date: '' };
const phase = { registration: '报名中', active: '进行中', settling: '结算中', finished: '已结束' };

export default function SeasonAdmin({ schedule }: { schedule: Schedule }) {
  const qc = useQueryClient(),
    owner = useTokenStore((s) => s.userId);
  const storage = 'fw-publish-' + owner;
  const [pending, setPending] = useState<Attempt | undefined>(
    () => JSON.parse(sessionStorage.getItem(storage) || 'null') ?? undefined,
  );
  const [draft, edit] = useState<Draft>(pending?.body ?? empty);
  const [preview, show] = useState<Preview>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [success, done] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['forward', owner, 'admin'] });
  const field = (id: keyof Draft, label: string, type = 'text') => (
    <label>
      {label}
      <input
        required
        type={type}
        value={draft[id]}
        onChange={(e) => {
          edit({ ...draft, [id]: e.target.value });
          show(undefined);
          fail('');
          done('');
        }}
      />
    </label>
  );
  function remember(attempt?: Attempt) {
    setPending(attempt);
    if (attempt) sessionStorage.setItem(storage, JSON.stringify(attempt));
    else sessionStorage.removeItem(storage);
  }
  async function submit(mode: 'preview' | 'publish' | 'verify') {
    if (busy) return;
    fail('');
    done('');
    setBusy(true);
    try {
      if (mode === 'preview') {
        const { title, start_date, end_date } = draft;
        show(await send<Preview>('admin/seasons/preview', { title, start_date, end_date }));
        return;
      }
      let attempt = pending;
      let id: string | undefined;
      if (mode === 'verify' && attempt) {
        await refresh();
        const { data } = await apiClient.get<{ committed: boolean; season_id?: string }>(
          '/forward/admin/seasons/request',
          { headers: { 'Idempotency-Key': attempt.key } },
        );
        if (data.committed) id = data.season_id;
      }
      if (!attempt && preview) {
        attempt = {
          key: token(),
          body: {
            title: preview.title,
            start_date: preview.start_date,
            end_date: preview.end_date,
            digest: preview.digest,
          },
        };
        remember(attempt);
      }
      if (!attempt || owner !== useTokenStore.getState().userId) return;
      if (!id) id = (await send<Season>('admin/seasons', attempt.body, attempt.key)).season_id;
      remember();
      edit(empty);
      show(undefined);
      done('已发布赛事 #' + id);
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['forward', owner, 'seasons'] })]);
    } catch (e) {
      show(undefined);
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        remember();
        fail(e.message);
        if (e.status === 403 || e.code === 46016) void refresh();
      } else fail(mode === 'preview' ? '无法预览，请重试' : '发布结果待核实，请核对原请求。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="fw">
      <h1>赛事管理</h1>
      {schedule.schedule_state !== 'ready' && (
        <Alert
          type="warning"
          title={schedule.schedule_state === 'disabled' ? '自动排期尚未启用' : '月赛待排期'}
          description={
            schedule.missing_day ? '交易日历缺口 ' + schedule.missing_day : '请检查自动排期任务和交易日历'
          }
        />
      )}
      <Card title="新建人工赛">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit('preview');
          }}
        >
          <fieldset disabled={busy || !!pending}>
            {field('title', '赛事名称')}
            <div className="fw-fields">
              {field('start_date', '开赛日', 'date')}
              {field('end_date', '收官日', 'date')}
            </div>
            <div className="fw-muted">
              起止日均须为交易日，开赛前至少留出 48 小时。统一初始资金 100 万元。
            </div>
            <Button htmlType="submit" type="primary" disabled={!!pending} loading={busy && !pending}>
              预览赛事
            </Button>
          </fieldset>
        </form>
        {pending && (
          <Button loading={busy} onClick={() => submit('verify')}>
            核对原请求并重试
          </Button>
        )}
        {error && <Alert title={error} type="error" />}
        {success && <Alert title={success} type="success" />}
      </Card>
      <h2>赛事排期</h2>
      {schedule.items.length === 0 && <span>暂无赛事</span>}
      {schedule.items.map((s) => (
        <div className="fw-fixture" key={s.season_id}>
          <div>
            <strong>{s.title}</strong> · #{s.season_id} · {phase[s.phase]}
            <div className="fw-muted">
              {s.start_date} 至 {s.end_date} · 发布人{' '}
              {s.created_by ? '#' + s.created_by : s.kind === 'monthly' ? '系统' : '历史赛事'}{' '}
              {s.opened_at && new Date(s.opened_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
            </div>
          </div>
        </div>
      ))}
      <Modal
        title="确认发布人工赛"
        open={!!preview}
        okText="确认发布"
        cancelText="取消"
        confirmLoading={busy}
        onCancel={() => {
          if (!busy) show(undefined);
        }}
        onOk={() => submit('publish')}
      >
        {preview && (
          <>
            <strong>{preview.title}</strong>
            <p>
              {preview.start_date} 至 {preview.end_date}
            </p>
            <p>报名截止 {preview.start_date} 09:30（上海时间）</p>
            <p>
              初始资金 ¥{Number(preview.capital).toLocaleString('zh-CN')} · {preview.rules}
            </p>
            发布后立即开放报名，不能修改或撤销。
          </>
        )}
      </Modal>
    </section>
  );
}
