import { useRef, useState } from 'react';
import { Alert, App, Button, Input, Modal } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { formulaApi } from '@/api/formula';
import { TDX_DAILY_PROFILE } from '@/dsl/profile';
import { RULE_TYPES, type RuleTypeDef } from '@/dsl/ruleTypes';
import type { SavedFormula } from '@/store/formula';

export default function NewFormula({
  uid,
  initial,
  rules,
  active,
  close,
  apply,
}: {
  uid: number;
  initial: RuleTypeDef;
  rules: Record<string, string>;
  active: () => boolean;
  close: () => void;
  apply: (field: string, text: string) => void;
}) {
  const { modal, message } = App.useApp();
  const qc = useQueryClient();
  const [kind, setKind] = useState(initial);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const latest = useRef(rules);
  latest.current = rules;
  const current = rules[kind.field] || '';
  async function copy() {
    if (
      text.trim() &&
      text !== current &&
      !(await modal.confirm({ title: '替换正在编辑的内容？', content: '带入策略中的' + kind.label }))
    )
      return;
    if (active()) setText(current);
  }
  async function save(use: boolean) {
    if (locked.current) return;
    const expression = text.trim(),
      title = name.trim();
    if (!title || !expression) {
      setError('请填写公式名称和内容');
      return;
    }
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const validation = await formulaApi.validate(expression, TDX_DAILY_PROFILE);
      if (!active()) return;
      if (!validation.valid || validation.formula_profile !== TDX_DAILY_PROFILE)
        throw Error(validation.error || '公式校验未通过或口径不一致');
      for (let offset = 0; ; offset += 100) {
        const rows = await formulaApi.listSaved({ scope: 'mine', rule_type: kind.type, limit: 100, offset });
        if (!active()) return;
        if (rows.some((f) => f.rule_type === kind.type && f.name.trim() === title))
          throw Error('该类别已有同名公式，请更换名称');
        if (rows.length < 100) break;
      }
      if (
        use &&
        current.trim() &&
        current !== expression &&
        !(await modal.confirm({
          title: '替换当前' + kind.label + '？',
          content: '保存「' + title + '」并替换该规则，其他规则保持不变。',
          okText: '保存并替换',
          cancelText: '取消',
        }))
      )
        return;
      if (!active()) return;
      const saved = await formulaApi.createSaved({
        name: title,
        rule_type: kind.type,
        expression,
        formula_profile: TDX_DAILY_PROFILE,
      });
      if (!active()) return;
      if (
        saved.owner_id !== uid ||
        saved.rule_type !== kind.type ||
        !saved.expression ||
        saved.validation_error
      )
        throw Error('返回的公式信息不匹配，请先核对公式库');
      qc.setQueryData<SavedFormula[]>(['saved-formulas', 'mine', uid], (rows = []) => [
        saved,
        ...rows.filter((f) => f.id !== saved.id),
      ]);
      void qc.invalidateQueries({ queryKey: ['saved-formulas'] });
      if (
        use &&
        (latest.current[kind.field] === rules[kind.field] ||
          (await modal.confirm({ title: '规则已变化，仍要引用？' }))) &&
        active()
      )
        apply(kind.field, saved.expression);
      if (active()) {
        message.success('已保存至个人公式库');
        close();
      }
    } catch (e) {
      if (active()) setError(e instanceof Error ? e.message : '保存失败，请核对公式库后重试');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      centered
      title="新增公式"
      className="wb wb-config"
      width={540}
      mask={{ closable: false }}
      closable={!busy}
      keyboard={!busy}
      onCancel={close}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            取消
          </Button>
          <Button disabled={busy} onClick={() => save(false)}>
            仅保存
          </Button>
          <Button type="primary" disabled={busy} onClick={() => save(true)}>
            保存并引用
          </Button>
        </>
      }
    >
      <div className="wb-pair">
        <label>
          公式名称
          <Input
            autoFocus
            id="formula-name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          公式类别
          <select
            aria-label="公式类别"
            value={kind.field}
            disabled={busy}
            onChange={(e) => setKind(RULE_TYPES.find((r) => r.field === e.target.value)!)}
          >
            {RULE_TYPES.map((r) => (
              <option value={r.field} key={r.field}>
                {r.label.slice(0, 2)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="wb-bar">
        <label htmlFor="formula-text">公式内容</label>
        <Button type="link" disabled={!current.trim() || busy} onClick={copy}>
          带入当前规则
        </Button>
      </div>
      <Input.TextArea
        id="formula-text"
        value={text}
        disabled={busy}
        rows={6}
        placeholder={kind.example}
        onChange={(e) => setText(e.target.value)}
      />
      <small>{kind.hint}。仅保存不会修改当前策略。</small>
      {error && <Alert type="error" title={error} />}
    </Modal>
  );
}
