import { App, Button, Dropdown } from 'antd';
import { useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { useTokenStore } from '@/store/auth';

type Props = {
  id: number;
  name: string;
  label: string;
  impact: string;
  disabledReason?: string;
  remove: () => Promise<unknown>;
  refresh: (deleted: boolean) => Promise<void>;
};

export default function DeleteMenu({ id, name, label, impact, disabledReason, remove, refresh }: Props) {
  const { modal, message } = App.useApp();
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const uid = useTokenStore((s) => s.userId);
  const reason = !Number.isSafeInteger(id) || id <= 0 ? '无效编号' : disabledReason;

  function confirm() {
    if (reason || submitting.current) return;
    modal.confirm({
      title: label + '？',
      content: (
        <div style={{ overflowWrap: 'anywhere' }}>
          <p>
            <strong>{name}</strong> #{id}
          </p>
          <p>{impact}</p>
          删除后无法在此页面恢复。
        </div>
      ),
      autoFocusButton: 'cancel',
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      async onOk() {
        if (submitting.current || !uid || useTokenStore.getState().userId !== uid) return;
        submitting.current = true;
        setPending(true);
        let deleted = false;
        try {
          await remove();
          deleted = true;
          message.success('已删除「' + name + '」');
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 0;
          if (!status || status === 504 || status === 408) {
            message.warning('删除结果待确认，正在重新加载列表。请核实后再操作。');
          } else {
            message.error(error instanceof Error ? error.message : '删除失败，请重试');
            if (status !== 409) return;
          }
        } finally {
          submitting.current = false;
          setPending(false);
        }
        if (useTokenStore.getState().userId === uid) await refresh(deleted);
      },
    });
  }

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      destroyOnHidden
      menu={{
        items: [
          {
            key: 'delete',
            label: reason ? label + '（' + reason + '）' : label,
            danger: true,
            disabled: !!reason,
            onClick: confirm,
          },
        ],
      }}
    >
      <Button type="text" aria-label={'更多操作 ' + name} loading={pending}>
        <span aria-hidden="true" style={{ letterSpacing: 2, fontWeight: 700 }}>
          ···
        </span>
      </Button>
    </Dropdown>
  );
}
