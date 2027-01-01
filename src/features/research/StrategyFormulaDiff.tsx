import { useMemo, useState } from 'react';
import { SwapOutlined } from '@ant-design/icons';
import type { StrategyVersion } from '@/types';
import { versionLabel } from './hub';
import { compareVersions, type Pair } from './strategyDiff';
type Props = { versions: StrategyVersion[]; initial: Pair; expanded: boolean };
export default function StrategyFormulaDiff({ versions, initial, expanded }: Props) {
  const [pair, setPair] = useState(initial);
  const [only, setOnly] = useState(true);
  const base = versions.find((v) => v.id === pair[0]),
    target = versions.find((v) => v.id === pair[1]);
  const result = useMemo(
    () => (expanded && base && target ? compareVersions(base, target) : undefined),
    [expanded, base, target],
  );
  if (!expanded) return null;
  if (!base || !target || !result)
    return (
      <button type="button" className="plain hint" onClick={() => setPair(initial)}>
        版本已失效，重新选择
      </button>
    );
  const labels = versions.map((v) => versionLabel(v.version_no, v.id));
  function label(v: StrategyVersion) {
    const name = versionLabel(v.version_no, v.id);
    return labels.indexOf(name) === labels.lastIndexOf(name) ? name : name + ' #' + v.id;
  }
  const { groups, counts, changed } = result;
  function picker(index: 0 | 1) {
    const other = pair[1 - index];
    return (
      <label>
        {index ? '对比版' : '基准版'}
        <select
          aria-label={index ? '对比版' : '基准版'}
          value={pair[index]}
          onChange={(e) => {
            const id = Number(e.target.value);
            if (id !== other && versions.some((v) => v.id === id)) setPair(index ? [other, id] : [id, other]);
          }}
        >
          {versions.map((v) => (
            <option key={v.id} value={v.id} disabled={other === v.id}>
              {label(v)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="formula-diff">
      <div className="diff-controls">
        {picker(0)}
        <button type="button" aria-label="交换版本" onClick={() => setPair([target.id, base.id])}>
          <SwapOutlined />
        </button>
        {picker(1)}
        <label className="push">
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
          只看差异
        </label>
      </div>
      <div className="diff-stats" aria-live="polite">
        <b>
          {label(base)} → {label(target)}
        </b>
        <strong>共 {changed} 项变化</strong>
        <span className="diff-edit">修改 {counts.修改}</span>
        <span className="mint">新增 {counts.新增}</span>
        <span className="neg">移除 {counts.移除}</span>
        <span className="push">未变化 {counts.未变化} 项</span>
        {counts.未比较 > 0 && <span>未比较 {counts.未比较} 项</span>}
      </div>
      {!changed && !counts.未比较 && <div className="diff-message">公式和交易参数无差异</div>}
      {Array.from(new Set(groups.map((g) => g.reason))).map(
        (reason) =>
          reason && (
            <div key={reason} className="diff-message">
              {reason}
            </div>
          ),
      )}
      {groups.map(({ name, status, rows, reason }) => {
        if (only && status === '未变化') return null;
        const shown = rows.filter((r) => !only || r.status !== '未变化');
        const hasParams = shown.some((r) => r.kind !== 'formula');
        const hasSource = shown.some((r) => r.kind === 'formula');
        return (
          <article className="diff-group" key={name}>
            <div className="diff-caption">
              <b>{name}</b>
              <span
                className={
                  status === '新增'
                    ? 'mint'
                    : status === '移除'
                      ? 'neg'
                      : status === '未变化'
                        ? ''
                        : 'diff-edit'
                }
              >
                {status}
              </span>
              <small className="push">
                {name === '公式口径'
                  ? '设置'
                  : hasParams
                    ? hasSource
                      ? '公式 · 交易参数'
                      : '交易参数'
                    : '公式'}
              </small>
            </div>

            {!shown.length && !reason && <div className="diff-message">两版均未设置</div>}
            {shown.map((row) => (
              <div key={row.label} className="diff-field">
                {(hasParams || shown.length > 1 || reason || name === '买入' || name === '卖出') && (
                  <div className="field-name">
                    {row.label} · {row.status}
                  </div>
                )}
                <div className="diff-columns">
                  {[row.before, row.after].map((parts, i) => (
                    <div key={i} className="diff-side">
                      <div className="diff-label">
                        <b className={i ? 'mint' : 'neg'}>
                          {parts.length && row.status !== '未变化' ? (i ? '＋' : '−') : '·'}
                        </b>
                        {i ? label(target) + ' 对比版' : label(base) + ' 基准版'}
                      </div>
                      <code>
                        {parts.length ? (
                          parts.map(({ text, changed }, k) =>
                            changed ? (
                              <mark
                                key={k}
                                data-space={
                                  row.whitespace
                                    ? text.replace(/ /g, '·').replace(/\t/g, '⇥').replace(/\n/g, '↵')
                                    : undefined
                                }
                              >
                                {text}
                              </mark>
                            ) : (
                              text
                            ),
                          )
                        ) : (
                          <span>未设置</span>
                        )}
                      </code>
                    </div>
                  ))}
                </div>
                {row.whitespace && <div className="diff-message">仅空白变化 · 空格、制表符或换行有变化</div>}
                {row.coarse && <div className="diff-message">长公式按段显示</div>}
              </div>
            ))}
          </article>
        );
      })}
      <div className="diff-foot">按保存内容对比。公式变化与回测收益的因果关系需另行验证。</div>
    </div>
  );
}
