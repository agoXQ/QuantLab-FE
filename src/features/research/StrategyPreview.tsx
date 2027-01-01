import { useState, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { StrategyVersion } from '@/types';
import { formulaProfileLabel } from '@/dsl/profile';
import { questions, steps } from './editor/studio';
import { versionLabel } from './hub';
import { rulesFor, supportedPlan, type RuleView } from './strategyReview';

function highlight(line: string) {
  return line.split(/(\b[A-Z_]\w*\b|\b\d+(?:\.\d+)?\b)/gi).map((token, i) => {
    if (i % 2 === 0) return token;
    if (/^\d/.test(token)) return <em key={i}>{token}</em>;
    return /^(AND|OR|NOT|TRUE|FALSE)$/i.test(token) ? <u key={i}>{token}</u> : <i key={i}>{token}</i>;
  });
}
function RulePanel({ index, rule }: { index: number; rule: RuleView }) {
  const buying = index === 2;
  return (
    <div className="studio">
      <div className="row">
        <b>{questions[index]}</b>
        <span className="mode active">{rule.mode}</span>
      </div>
      {rule.note && <div className="review-note">{rule.note}</div>}
      {!!rule.batches?.length && (
        <>
          {buying && (
            <div aria-hidden className="review-strip">
              {rule.batches.map((b, i) => (
                <i key={i} style={{ width: b.ratio }} />
              ))}
            </div>
          )}
          <div className="review-row review-head">
            <span>批次</span>
            <span>执行条件</span>
            <span>{buying ? '占单股预算' : '占当时持仓'}</span>
          </div>
          {rule.batches.map((b, i) => (
            <div className="review-row" key={i}>
              <b>{b.name}</b>
              <code>{highlight(b.text || '—')}</code>
              <strong data-unit={buying ? '占单股预算' : '占当时持仓'}>{b.ratio}</strong>
            </div>
          ))}
          {!buying && rule.text && <b>独立清仓条件</b>}
        </>
      )}
      {rule.text && (
        <div className="source">
          {rule.text.split(/\r?\n/).map((line, i) => (
            <div key={i}>
              <span className="line" aria-hidden>
                {i + 1}
              </span>
              <code>{highlight(line)}</code>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function StrategyPreview({
  version: v,
  notice,
}: {
  version?: StrategyVersion;
  notice?: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const rules = v ? rulesFor(v) : [];
  const index = rules[step] ? step : rules.findIndex(Boolean);
  // Only persist a fallback after the requested version has been resolved.
  useEffect(() => {
    if (v) setStep(Math.max(0, index));
  }, [v, index]);
  const rule = rules[index];
  return (
    <section className="strategy-preview">
      <div className="title">
        <h3>公式预览</h3>
        {v && (
          <>
            <span className="context">{versionLabel(v.version_no, v.id)}</span>
            <span className="faint">{formulaProfileLabel(v.formula_profile)}</span>
            {rules[0] && (
              <Link className="link push" to={'/formulas/sandbox?version_id=' + v.id}>
                试算选股
              </Link>
            )}
          </>
        )}
      </div>
      {!v ? (
        <div className="hint">{notice || '暂无版本'}</div>
      ) : v.can_view_formula !== true ? (
        <div className="hint">暂无权限查看此版本公式</div>
      ) : (
        <>
          {v.trading_plan && !supportedPlan(v.trading_plan) && (
            <div className="hint">暂不支持此交易计划，仅显示原始规则。</div>
          )}
          {rule ? (
            <>
              <nav className="wb-categories" aria-label="公式类别">
                {steps.map(({ label, field }, i) => (
                  <button
                    key={field}
                    disabled={!rules[i]}
                    aria-pressed={index === i}
                    onClick={() => setStep(i)}
                  >
                    <i aria-hidden>{i + 1}</i>
                    {label.slice(0, 2)}
                  </button>
                ))}
              </nav>
              <RulePanel key={v.id} index={index} rule={rule} />
            </>
          ) : (
            <div className="hint">此版本暂无公式</div>
          )}
        </>
      )}
    </section>
  );
}
