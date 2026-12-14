import { useEffect, useRef, useState, type ReactNode } from 'react';
import { App, Button, Modal } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { formulaApi } from '@/api/formula';
import { TDX_DAILY_PROFILE } from '@/dsl/profile';
import {
  steps,
  modes,
  activeFields,
  fmt,
  issue,
  total,
  row,
  summaries,
  type Studio,
  type Rules,
  type Row,
} from './studio';
import './studio.css';

const questions = [
  '哪些股票可以入选？',
  '先买哪一只？',
  '如何建仓和加仓？',
  '如何减仓和清仓？',
  '每只股票分多少资金？',
  '什么时候调整组合？',
  '何时限制交易？',
];
const hints = [
  '填写筛选条件，或从公式库引用。',
  '按得分从高到低排列，同分按股票代码排序。',
  '先选首次建仓条件，再分配每一批资金。未投入的预算留给后续加仓。',
  '减仓按当时持仓计算。独立清仓条件可跳过剩余批次。',
  '单股预算决定每次建仓和加仓的金额。',
  '换股会重新选股，调整权重仅针对已有持仓。',
  '账户回撤按权益峰值计算，个股风险公式只控制持仓退出。',
];
type Common = { s: Studio; r: Rules; go?: (i: number) => void };
export function Overview({ s, r, go, editStep }: Common & { editStep?: (i: number) => void }) {
  const texts = summaries(s, r);
  return (
    <div className="st-overview">
      {steps.map(({ field, label }, i) => {
        const content = (
          <>
            <b>{label.slice(0, 2)}</b>
            <span>{issue(s, r, i) || texts[i]}</span>
          </>
        );
        return go ? (
          <button key={field} aria-pressed={s.step === i} onClick={() => go(i)}>
            {content}
          </button>
        ) : (
          <div key={field}>
            {content}
            {editStep && (
              <button aria-label={'修改' + label.slice(0, 2)} onClick={() => editStep(i)}>
                修改
              </button>
            )}
            {activeFields(s)[i] && i !== 0 && <code>{r[field]}</code>}
            {(i === 2 && s.mode[2] ? s.buy : i === 3 && s.mode[3] === 1 ? s.trim : []).map((x, j) => (
              <code key={j}>
                {i === 2 ? (j ? '加仓 ' + j : '建仓') : '减仓 ' + (j + 1)} · {x.pct}%{' '}
                {i === 2 ? '预算' : '当前持仓'} · {x.expression || (s.direct ? '直接建仓' : r.buy_rule)}
              </code>
            ))}
          </div>
        );
      })}
    </div>
  );
}
type Edit = { title: string; value: string; label?: string; index?: number };
type Props = Common & {
  go: (i: number) => void;
  update: (s: Studio, patch?: Rules) => void;
  formulas: { name: string; expression: string }[];
  editor: ReactNode;
  publish: () => void;
  busy: boolean;
  problem?: string;
};
export function StudioPanel({ s, r, go, update, formulas, editor, publish, busy, problem }: Props) {
  const { message } = App.useApp();
  const i = s.step,
    def = steps[i],
    m = s.mode[i],
    buy = i === 2;
  const [editing, edit] = useState<Edit>();
  const [error, fail] = useState('');
  const [checking, setChecking] = useState(false);
  const latest = useRef(r);
  useEffect(() => {
    latest.current = r;
    return () => {
      latest.current = {};
    };
  }, [r]);
  const patch = (v: Partial<Studio>) => {
    fail('');
    update({ ...s, ...v, done: s.done.filter((n) => n !== i) });
  };
  const rows = buy ? s.buy : s.trim;
  const changeRows = (a: Row[]) => patch(buy ? { buy: a } : { trim: a });
  const changeRow = (j: number, v: Partial<Row>) =>
    changeRows(rows.map((x, k) => (k === j ? { ...x, ...v } : x)));
  function open(title: string, j?: number) {
    const x = j === undefined ? undefined : rows[j];
    edit({ title, index: j, value: x?.expression ?? r[def.field] ?? '', label: x?.label });
  }
  async function validate(value: string) {
    if (!value.trim()) return '请填写触发条件';
    const result = await formulaApi.validate(value, TDX_DAILY_PROFILE).catch(() => undefined);
    if (!result || result.formula_profile !== TDX_DAILY_PROFILE) return '校验服务不可用或公式口径不一致';
    return result.valid ? '' : result.error || '公式未通过校验';
  }
  async function apply() {
    if (!editing || checking) return;
    setChecking(true);
    const err = await validate(editing.value);
    setChecking(false);
    if (latest.current !== r) return;
    if (err) {
      message.error(err);
      return;
    }
    if (editing.index !== undefined)
      changeRow(editing.index, { expression: editing.value.trim(), label: editing.label });
    else update({ ...s, done: s.done.filter((n) => n !== i) }, { [def.field]: editing.value.trim() });
    edit(undefined);
    fail('');
  }
  async function next() {
    const err = issue(s, r, i);
    if (err) {
      fail(err);
      return;
    }
    if (i === 6) {
      publish();
      return;
    }
    const expressions = activeFields(s)[i] ? [{ title: def.label, value: r[def.field] }] : [];
    if ((buy && m) || (i === 3 && m === 1))
      rows.forEach((v, j) => {
        if (!buy || j)
          expressions.push({ title: buy ? '加仓 ' + j : '减仓 ' + (j + 1), value: v.expression });
      });
    for (const { title, value } of expressions) {
      setChecking(true);
      const error = await validate(value);
      setChecking(false);
      if (latest.current !== r) return;
      if (error) {
        fail(title + ' · ' + error);
        return;
      }
    }
    update({ ...s, done: [...new Set([...s.done, i])], step: i + 1 });
  }
  const link = (title: string, j?: number) => {
    const value = j === undefined ? r[def.field] : rows[j].label || rows[j].expression;
    return (
      <button className="st-link" aria-label={'编辑' + title} onClick={() => open(title, j)}>
        <em>ƒx</em>
        <span>{value || '填写或引用公式'}</span>
        <EditOutlined />
      </button>
    );
  };
  const number = (label: string, k: 'slots' | 'budget' | 'freeze' | 'exit') => (
    <label>
      {label}
      <input type="number" min={0} value={s[k]} onChange={(e) => patch({ [k]: e.target.value })} />
    </label>
  );
  const budget = s.mode[4] === 2 ? 0 : s.mode[4] === 1 ? +s.budget : 100 / +s.slots;
  const portions = buy && m ? rows.map((x) => +x.pct) : [100];
  const example = (
    <div className="st-note">
      {budget > 0 && Number.isFinite(budget)
        ? '以 100 万元为例，单股预算 ' +
          fmt(budget) +
          ' 万元，' +
          (buy
            ? '各批投入 ' + portions.map((n) => fmt((budget * n) / 100) + ' 万元').join(' → ')
            : '最多持有 ' + s.slots + ' 只') +
          '。示意忽略费用和整手取整。'
        : '按仓位公式返回的比例分配单股预算。'}
    </div>
  );
  let left = 1000;
  const remaining = s.trim.map((x) => (left *= 1 - Number(x.pct) / 100));
  const batches = (
    <>
      <div className="st-line">
        <b>{buy ? '单股预算分配' : '分批退出顺序'}</b>
        {buy && (
          <span className={Math.abs(total(rows) - 100) > 1e-7 ? 'st-error' : 'st-green'}>
            合计 {fmt(total(rows))}%
          </span>
        )}
      </div>
      <div className="st-strip">
        {rows.map((x, j) => (
          <i key={j} style={{ flex: buy ? +x.pct : (j ? remaining[j - 1] : 1000) - remaining[j] }} />
        ))}
        {!buy && <i style={{ flex: left, background: '#354557' }} />}
      </div>
      <div className="st-row st-head">
        <span>批次</span>
        <span>触发条件</span>
        <span>{buy ? '占单股预算' : '占当前持仓'}</span>
      </div>
      {rows.map((x, j) => {
        const first = buy && !j,
          name = first ? '建仓' : buy ? '加仓 ' + j : '减仓 ' + (j + 1);
        return (
          <div className="st-row" key={j}>
            <b>{first ? '首次建仓' : name}</b>
            {first && s.direct ? <small>入选后直接建仓</small> : link(name, first ? undefined : j)}
            <label>
              <input
                type="number"
                aria-label={name + '比例'}
                value={x.pct}
                min={0}
                max={100}
                onChange={(e) => changeRow(j, { pct: e.target.value })}
              />{' '}
              %
            </label>
            {!first && rows.length > (buy ? 2 : 1) && (
              <button aria-label={'删除' + name} onClick={() => changeRows(rows.filter((_, k) => k !== j))}>
                ×
              </button>
            )}
          </div>
        );
      })}
      <div className="st-line">
        <button
          className="st-green"
          aria-label={buy ? '添加加仓批次' : '添加减仓批次'}
          disabled={rows.length >= 5}
          onClick={() => changeRows([...rows, row(buy ? '' : '50')])}
        >
          ＋ 添加{buy ? '加仓' : '减仓'}批次
        </button>
        <small>各批按顺序触发，最多 5 批</small>
      </div>
    </>
  );
  return (
    <>
      <div className="st-line">
        <h3>{questions[i]}</h3>
        {!!i && (
          <div className="st-mode">
            {modes[i].map((name, k) => (
              <button
                key={name}
                aria-pressed={m === k}
                onClick={() => patch({ mode: s.mode.map((v, n) => (n === i ? k : v)) })}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
      <p>{hints[i]}</p>
      {i === 0 && (
        <>
          <button className="st-library st-green" onClick={() => open('选股公式')}>
            从公式库引用 ›
          </button>
          {editor}
          <div className="st-note">下一步考虑候选数量超过持仓名额时，应该优先买入谁。</div>
        </>
      )}
      {i === 1 &&
        (m ? link('排序公式') : <div className="st-note">沿用选股信号得分，同分时按股票代码排序。</div>)}
      {buy && (
        <>
          <label className="st-check">
            <input type="checkbox" checked={s.direct} onChange={(e) => patch({ direct: e.target.checked })} />
            入选后直接建仓，不额外判断买入信号
          </label>
          {m ? batches : !s.direct && link('首次建仓')}
          {example}
        </>
      )}
      {i === 3 &&
        (m === 2 ? (
          <div className="st-note">
            不设置主动卖出条件。调仓或风控仍可能触发退出。
            {!s.mode[5] && !s.mode[6] ? '当前没有退出条件。' : ''}
          </div>
        ) : (
          <>
            {m === 1 && batches}
            <div className="st-line">
              <b>独立清仓</b>
              <small>触发后全部退出</small>
            </div>
            {link('独立清仓')}
            {m === 1 && (
              <div className="st-note">
                以 1,000 股为例，依次剩余 {remaining.map((n) => fmt(n) + ' 股').join(' → ')}
                。示意忽略整手取整。
              </div>
            )}
          </>
        ))}
      {i === 4 && (
        <>
          <div className="st-fields">
            {number('最多持有（只）', 'slots')}
            {m === 1 && number('单股预算 %', 'budget')}
            {m === 2 && link('仓位公式')}
          </div>
          {example}
        </>
      )}
      {i === 5 &&
        (m ? (
          <>
            <label>
              触发方式
              <select value={s.period} onChange={(e) => patch({ period: e.target.value })}>
                <option value="daily">每日</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
                <option value="formula">公式触发</option>
              </select>
            </label>
            {s.period === 'formula' && link('调仓公式')}
          </>
        ) : (
          <div className="st-note">不主动调仓。出现空缺时仍可按策略补位。</div>
        ))}
      {i === 6 &&
        (m ? (
          <>
            <div className="st-fields">
              {number('暂停增仓回撤 %', 'freeze')}
              {number('强制清仓回撤 %', 'exit')}
            </div>
            <label className="st-check">
              <input type="checkbox" checked={s.risk} onChange={(e) => patch({ risk: e.target.checked })} />
              使用个股风险公式
            </label>
            {s.risk && editor}
          </>
        ) : (
          <div className="st-note">当前未配置额外的个股和账户风险限制。</div>
        ))}
      {(error || problem) && (
        <p role="alert" className="st-error">
          {error || problem}
        </p>
      )}
      <footer className="st-line">
        <button disabled={!i} aria-label="上一步" onClick={() => go(i - 1)}>
          ← 上一步
        </button>
        <small>第 {i + 1} / 7 步</small>
        <Button
          type="primary"
          disabled={busy}
          loading={checking}
          onClick={next}
          aria-label={i === 6 ? '检查并预览发布' : '下一步：' + steps[i + 1].label.slice(0, 2)}
        >
          {i === 6 ? '检查并预览发布' : '下一步：' + steps[i + 1].label.slice(0, 2)} →
        </Button>
      </footer>
      {editing && (
        <Modal
          title={editing.title}
          open
          onCancel={() => {
            if (!checking) edit(undefined);
          }}
          okText="使用公式"
          cancelText="取消"
          onOk={apply}
          confirmLoading={checking}
          className="wb st-modal"
          mask={{ closable: false }}
        >
          <label>
            从公式库引用
            <select
              disabled={checking}
              value=""
              onChange={(e) => {
                const x = [...formulas, { name: '内置示例', expression: def.example }][+e.target.value];
                if (x) edit({ ...editing, value: x.expression, label: x.name });
              }}
            >
              <option value="" disabled>
                选择公式，只复制表达式
              </option>
              {[...formulas, { name: '内置示例', expression: def.example }].map((f, j) => (
                <option value={j} key={j}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <textarea
            disabled={checking}
            aria-label="触发条件"
            rows={6}
            placeholder={def.example}
            value={editing.value}
            onChange={(e) => edit({ ...editing, value: e.target.value, label: undefined })}
          />
          <small>{def.hint}</small>
        </Modal>
      )}
    </>
  );
}
