import { Overview } from './StudioPanel';
import type { Studio } from './studio';
import { useState } from 'react';
import { Alert, App, Button, Input, Modal } from 'antd';
import { useTokenStore } from '@/store/auth';
import { PolicyPanel } from './PolicyPanel';
import { Invalid, presets, templateStore, type Key, type Settings } from './policy';

export function policyPage(key: Key) {
  if (key === 'start' || key === 'end') return 0;
  if (key === 'mode' || key === 'period') return 2;
  if (key === 'exit' || key === 'freeze') return 3;
  return 1;
}
export default function BacktestDialog({
  uid,
  studio,
  locked,
  importTemplate,
  title,
  value,
  onChange,
  rules,
  page,
  setPage,
  busy,
  error,
  onRun,
  onClose,
}: {
  uid: number;
  studio?: Studio;
  locked?: boolean;
  importTemplate: (v: Settings) => void;
  title: string;
  value: Settings;
  onChange: (s: Settings) => void;
  rules: Record<string, string>;
  page: number;
  setPage: (i: number) => void;
  busy: boolean;
  error: string;
  onRun: () => void;
  onClose: () => void;
}) {
  const { modal, message } = App.useApp();
  const store = templateStore(uid);
  function read() {
    try {
      return { rows: store.list(), error: '' };
    } catch (e) {
      return { rows: [], error: (e as Error).message };
    }
  }
  const [data, setData] = useState(read);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState('');
  const personal = data.rows.find((t) => t.name === selected);
  const chosen = personal ?? presets.find((t) => t.name === selected);
  async function confirm(title: string, content: string) {
    return (
      (await modal.confirm({ title, content, okText: '确认', cancelText: '取消' })) &&
      useTokenStore.getState().userId === uid
    );
  }
  async function save() {
    const key = name.trim();
    const old = data.rows.find((t) => t.name === key);
    if (old && !(await confirm('覆盖同名模板？', key))) return;
    try {
      store.put(key, value, old);
      setData(read());
      setSelected(key);
      setSaving(false);
      setNotice('');
      message.success('已保存至本机');
    } catch (e) {
      if (e instanceof Invalid) {
        setSaving(false);
        setPage(policyPage(e.field));
        requestAnimationFrame(() => document.getElementById('wb-' + e.field)?.focus());
      }
      setNotice((e as Error).message);
    }
  }
  async function remove() {
    if (!personal || !(await confirm('删除模板？', personal.name + ' 将从本机移除，历史任务不受影响。')))
      return;
    try {
      store.remove(personal);
      setData(read());
      setSelected('');
      setNotice('');
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  async function apply() {
    if (
      !chosen ||
      !(await confirm(
        '套用「' + chosen.name + '」？',
        studio
          ? '将复制建仓批次、持仓额度、调仓周期与账户风控到草稿。保留仓位公式与卖出规则，不导入旧版重复减仓。请检查后再保存。'
          : '将覆盖仓位、调仓和账户风控配置，保留本次日期与策略公式。',
      ))
    )
      return;
    if (studio) {
      importTemplate({ ...value, ...chosen.policy });
      return;
    }
    onChange({ ...value, ...chosen.policy });
    setPage(1);
    setNotice('');
  }
  return (
    <Modal
      open
      centered
      width={660}
      className="wb wb-config"
      title={'策略回测 · ' + (title || '未命名策略')}
      onCancel={onClose}
      keyboard={!busy}
      closable={!busy}
      mask={{ closable: false }}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button type="primary" aria-label="运行回测" loading={busy} onClick={onRun}>
            运行回测
          </Button>
        </>
      }
    >
      {locked && studio ? (
        <small>交易设置来自此版本。请在编辑策略时套用模板并保存新版本。</small>
      ) : (
        <>
          {' '}
          <div className="wb-templates">
            <select
              id="wb-template"
              aria-label="回测模板"
              value={selected}
              disabled={busy}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">选择回测模板</option>
              <optgroup label="内置模板">
                {presets.map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
              </optgroup>
              <optgroup label="我的模板">
                {data.rows.map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
              </optgroup>
            </select>
            <Button aria-label="套用" disabled={!chosen || busy} onClick={apply}>
              套用
            </Button>
            {personal && (
              <Button disabled={busy} onClick={remove}>
                删除模板
              </Button>
            )}
            {!studio && (
              <Button
                disabled={busy || !!data.error}
                onClick={() => {
                  setSaving(true);
                  setName('');
                  setNotice('');
                }}
              >
                另存为模板
              </Button>
            )}
          </div>
          <small>
            {chosen
              ? '模板预览 · 最多 ' +
                chosen.policy.max +
                ' 只 · 分批 ' +
                chosen.policy.steps +
                '% · 清仓 ' +
                (chosen.policy.exit ? chosen.policy.exit + '%' : '关闭')
              : studio
                ? '交易设置跟随策略版本。套用旧模板将返回编辑，日期保留。'
                : '参数仅随回测任务保存。套用模板不会更改日期。'}
          </small>
        </>
      )}
      {data.error && <Alert type="warning" title={data.error} />}
      {studio ? (
        <details>
          <summary>查看本次交易规则</summary>
          <Overview s={studio} r={rules} />
        </details>
      ) : (
        <nav className="wb-config-tabs">
          {['回测区间', '仓位管理', '调仓规则', '账户风控'].map((t, i) => (
            <button key={t} disabled={busy} aria-pressed={page === i} onClick={() => setPage(i)}>
              {t}
            </button>
          ))}
        </nav>
      )}
      <PolicyPanel
        page={page}
        value={value}
        onChange={(v) => {
          setNotice('');
          onChange(v);
        }}
        rules={rules}
        disabled={busy}
      />
      {(error || (!saving && notice)) && <Alert type="error" title={notice || error} />}
      {saving && (
        <Modal
          open
          centered
          title="另存为回测模板"
          onCancel={() => {
            setSaving(false);
            setNotice('');
          }}
          onOk={save}
          okText="保存模板"
          cancelText="取消"
        >
          <p>仅保存在当前浏览器的登录账号下，清理浏览器数据后会丢失。不含日期和策略公式。</p>
          <Input
            autoFocus
            id="template-name"
            maxLength={24}
            aria-label="模板名称"
            placeholder="输入模板名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {notice && <Alert type="error" title={notice} />}
        </Modal>
      )}
    </Modal>
  );
}
