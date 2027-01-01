import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Form, Modal } from 'antd';
import { ShareAltOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { strategyApi } from '@/api/strategy';
import { communityApi } from '@/api/community';
import { ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';
import { CommunityPostFields } from '@/components/CommunityPublishModal';
import type { Strategy } from '@/types';

type Props = {
  sid: number;
  version?: number;
  currentId?: number;
  currentLabel: string;
  onCurrent: () => void;
  compact?: boolean;
};
type Draft = { title: string; summary?: string };
function uncertain(error: unknown) {
  return !(error instanceof ApiError) || !error.status || error.status === 408 || error.status >= 500;
}
// A fixed strategy target must never follow the generic community object picker.
export default function StrategyShare({ sid, version, currentId, currentLabel, onCurrent, compact }: Props) {
  const uid = useTokenStore((s) => s.userId);
  const qc = useQueryClient(),
    nav = useNavigate();
  const { message, modal } = App.useApp();
  const [target, setTarget] = useState<Strategy & { label: string }>();
  const [notice, setNotice] = useState('');
  const [blocked, block] = useState(false);
  const [retryPost, retry] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  const prompt = useRef<ReturnType<typeof modal.confirm> | null>(null);
  function confirm(options: Parameters<typeof modal.confirm>[0]) {
    const dialog = modal.confirm(options);
    prompt.current = dialog;
    return dialog;
  }
  const [form] = Form.useForm<Draft>();
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      prompt.current?.destroy();
    };
  }, []);
  const valid = () => active.current && !!uid && useTokenStore.getState().userId === uid;
  function refresh() {
    void qc.invalidateQueries({ queryKey: ['strategy', sid, uid] });
    void qc.invalidateQueries({ queryKey: ['research-assets', uid] });
  }
  async function read() {
    const s = await strategyApi.get(sid);
    if (
      !valid() ||
      s.id !== sid ||
      s.author_id !== uid ||
      ![1, 2].includes(s.status) ||
      !Number.isSafeInteger(s.current_version_id) ||
      s.current_version_id <= 0
    )
      throw new Error('策略不可用，请核对权限');
    return s;
  }
  async function open() {
    if (lock.current || !version) return;
    lock.current = true;
    setBusy(true);
    try {
      const s = await read();
      if (currentId !== s.current_version_id) {
        refresh();
        message.warning('当前版本已变化，请核对后重新分享');
        return;
      }
      if (version !== s.current_version_id) {
        const yes = await confirm({
          title: '分享当前版本',
          content: '社区帖子关联当前策略，历史版本不会被公开。',
          okText: '切回 ' + currentLabel + ' 并继续',
          cancelText: '取消',
        });
        if (!yes || !valid()) return;
        onCurrent();
      }
      form.setFieldsValue({
        title: ('分享策略：' + s.title).slice(0, 120),
        summary: s.description?.slice(0, 1500) || '分享这版策略的选股规则和回测表现，欢迎一起讨论。',
      });
      setNotice('');
      block(false);
      retry(false);
      setTarget({ ...s, label: currentLabel });
    } catch (e) {
      if (valid()) message.error(e instanceof Error ? e.message : '加载策略失败');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function submit() {
    if (lock.current || blocked || !target || !valid()) return;
    lock.current = true;
    setBusy(true);
    const vid = target.current_version_id;
    let stage: 'check' | 'publish' | 'post' = 'check';
    try {
      const values = await form.validateFields();
      if (!valid()) return;
      if (target.visibility !== 2 || target.status !== 2) {
        const yes = await confirm({
          title: '确认公开并发布？',
          content: target.label + ' 将公开，其他用户可以查看、讨论和复制此策略。',
          okText: '确认公开并发布',
          cancelText: '取消',
        });
        if (!yes || !valid()) return;
      }
      let live = await read();
      if (
        live.current_version_id !== vid ||
        live.visibility !== target.visibility ||
        live.status !== target.status
      ) {
        refresh();
        block(true);
        setNotice('策略版本或可见性已变化，请核对后重新分享');
        return;
      }
      if (live.visibility !== 2 || live.status !== 2) {
        stage = 'publish';
        await strategyApi.publish(sid, vid);
        refresh();
        stage = 'check';
        setTarget({ ...target, visibility: 2, status: 2 });
        setNotice('策略已公开，正在核对版本');
        live = await read();
        if (live.current_version_id !== vid || live.visibility !== 2 || live.status !== 2) {
          block(true);
          setNotice('公开后状态已变化，请重新核对，尚未发帖');
          return;
        }
      }
      if (!valid()) return;
      stage = 'post';
      const id = await communityApi.createContent({
        content_type: 'strategy',
        object_id: sid,
        title: values.title,
        summary: values.summary,
      });
      if (!valid()) return;
      if (!Number.isSafeInteger(id) || id <= 0) throw Error('missing content id');
      void qc.invalidateQueries({ queryKey: ['community-feed'] });
      setTarget(undefined);
      message.success('已发布到社区');
      nav('/community/' + id);
    } catch (error) {
      if (!valid() || (error && typeof error === 'object' && 'errorFields' in error)) return;
      if (stage === 'post') {
        if (uncertain(error)) {
          block(true);
          setNotice('策略已公开，发帖结果待确认，请先核对社区记录');
        } else {
          retry(true);
          setNotice('策略已公开，发帖失败，请核对后重试');
        }
      } else if (stage === 'publish' && uncertain(error)) {
        block(true);
        refresh();
        setNotice('公开结果待确认，尚未发帖，请刷新核对');
        try {
          const live = await read();
          if (live.visibility === 2 && live.status === 2 && live.current_version_id === vid) {
            setTarget({ ...live, label: target.label });
            retry(true);
            block(false);
            setNotice('已核实策略已公开，尚未发帖');
          }
        } catch {
          /* Keep the uncertain state until explicitly verified. */
        }
      } else {
        setNotice(
          stage === 'publish'
            ? '公开失败，尚未发帖，请检查权限或版本'
            : '无法核对当前版本和权限，尚未发帖，请重试',
        );
      }
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <>
      <Button
        type={compact ? 'text' : 'default'}
        aria-label="分享"
        icon={<ShareAltOutlined />}
        disabled={!uid || !version}
        loading={!target && busy}
        onClick={open}
      >
        <span className="share-text">分享</span>
      </Button>
      {target && (
        <Modal
          open
          title="分享到社区"
          width={480}
          onCancel={() => {
            if (!lock.current) setTarget(undefined);
          }}
          onOk={submit}
          okText={retryPost ? '仅重试发帖' : '发布到社区'}
          cancelText="取消"
          confirmLoading={busy}
          okButtonProps={{ disabled: blocked }}
          cancelButtonProps={{ disabled: busy }}
          maskClosable={!busy}
        >
          <p>
            {target.title} · {target.label}
          </p>
          <Alert
            showIcon
            type={notice ? 'warning' : 'info'}
            title={
              notice ||
              (target.visibility === 2 && target.status === 2
                ? '当前已公开，社区帖子将关联此策略。'
                : '当前为私有策略，发布前需要确认公开。')
            }
          />
          <Form style={{ marginTop: 12 }} form={form} layout="vertical" disabled={busy || blocked}>
            <CommunityPostFields />
          </Form>
        </Modal>
      )}
    </>
  );
}
