import type { Key, Settings } from './policy';

export function PolicyPanel({
  value: v,
  onChange,
  rules,
  disabled,
  page,
}: {
  value: Settings;
  onChange: (next: Settings) => void;
  rules: Record<string, string>;
  disabled: boolean;
  page: number;
}) {
  function props(k: Key) {
    return {
      id: 'wb-' + k,
      value: v[k],
      onChange: (e: { target: { value: string } }) => onChange({ ...v, [k]: e.target.value }),
    };
  }
  const field = (k: Key, label: string, placeholder = '', type = 'text') => (
    <label>
      {label}
      <input {...props(k)} type={type} placeholder={placeholder} autoComplete="off" />
    </label>
  );
  return (
    <fieldset className="wb-policy" disabled={disabled}>
      {page === 0 && (
        <>
          <div className="wb-pair">
            {field('start', '开始日期', '', 'date')}
            {field('end', '结束日期', '', 'date')}
          </div>
          <small>默认 A 股范围 · 100 万元 · 基准沪深 300</small>
        </>
      )}
      {page === 1 && (
        <>
          <div className="wb-pair">
            {field('max', '最多持有（只）', '5', 'number')}
            {field('budget', '单股预算 %', '按名额等分', 'number')}
          </div>
          {rules.position_rule?.trim() && <small>策略仓位公式优先于固定预算。</small>}
          <div className="wb-pair">
            {field('steps', '分批比例 %', '如 40/30/30')}
            {field('add', '加仓条件', '分批时必填')}
          </div>
          <div className="wb-pair">
            {field('trim', '减仓条件', '与比例配对')}
            {field('ratio', '减仓比例 %', '按当前持股数', 'number')}
          </div>
          <small>分批比例用 / 分隔，合计 100%。剩余额度保留给该股。</small>
        </>
      )}
      {page === 2 && (
        <>
          <label>
            调仓方式
            <select {...props('mode')}>
              <option value="">关闭 · 按需补位</option>
              <option value="rotate">换股调仓</option>
              <option value="weight">仅调整权重</option>
            </select>
          </label>
          {v.mode &&
            (rules.rebalance_rule?.trim() ? (
              <small>由策略中的调仓公式触发，优先于周期。</small>
            ) : (
              <label>
                调仓周期
                <select {...props('period')}>
                  <option value="daily">每日</option>
                  <option value="weekly">每周</option>
                  <option value="monthly">每月</option>
                </select>
              </label>
            ))}
        </>
      )}
      {page === 3 && (
        <>
          <small>按账户权益峰值计算回撤。策略风险公式仅控制个股退出。</small>
          <div className="wb-pair">
            {field('freeze', '禁止增仓 %', '关闭', 'number')}
            {field('exit', '强制清仓 %', '关闭', 'number')}
          </div>
        </>
      )}
    </fieldset>
  );
}
