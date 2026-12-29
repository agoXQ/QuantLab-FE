import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Modal, type InputRef } from 'antd';
import {
  calculateIndicator, stockMainIndicator, type MainIndicator, type StockMainConfig,
} from '@/indicators/stockIndicators';
import { checkBoll, checkPeriods, defaults, preferenceKey, readMainConfig } from '@/indicators/stockMainPreferences';

function load() {
  try { return readMainConfig(localStorage.getItem(preferenceKey)); } catch { return defaults; }
}

export function useStockMain(bars: Parameters<typeof calculateIndicator>[1], selected?: number) {
  const [config, update] = useState(load);
  const [warning, warn] = useState<string>();
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== preferenceKey && event.key !== null) return;
      update(load());
      warn(undefined);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function apply(next: StockMainConfig) {
    update(next);
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(next));
      warn(undefined);
    } catch {
      warn('无法保存到本机，主图设置仅本页有效');
    }
  }
  const definition = useMemo(() => stockMainIndicator(config), [config]);
  const mainSeries = useMemo(() => calculateIndicator(definition, bars), [definition, bars]);
  return {
    config, warning, mainSeries, mainIndicator: config.selected, title: definition.title,
    lowHistory: selected != null && mainSeries.some(line => line.values.get(selected) == null),
    setMainIndicator: (next: MainIndicator) => apply({ ...config, selected: next }), apply,
  };
}

interface EditorProps {
  config: StockMainConfig;
  onApply: (next: StockMainConfig) => void;
  onClose: () => void;
}

export function StockMainEditor({ config, onApply, onClose }: EditorProps) {
  // Freeze the edited field while storage events may update other preferences.
  const [kind] = useState(() => config.selected === 'none' ? 'ma' : config.selected);
  const [period, setPeriod] = useState(() => kind === 'boll' ? String(config.boll.period) : config[kind].join(','));
  const [multiplier, setMultiplier] = useState(() => String(config.boll.multiplier));
  const [issue, setIssue] = useState<{ field: string; error: string }>();
  const first = useRef<InputRef>(null);
  const second = useRef<InputRef>(null);
  const name = kind.toUpperCase();
  function reset() {
    setIssue(undefined);
    setPeriod(kind === 'boll' ? String(defaults.boll.period) : defaults[kind].join(','));
    setMultiplier(String(defaults.boll.multiplier));
    first.current?.focus();
  }
  function submit() {
    const checked = kind === 'boll' ? checkBoll(period, multiplier) : checkPeriods(period);
    if ('error' in checked) {
      setIssue(checked);
      (checked.field === 'period' ? first : second).current?.focus();
      return;
    }
    onApply({ ...config, selected: kind, [kind]: checked.value });
    onClose();
  }
  return <Modal open width={420} title={name + ' 主图参数'} onCancel={onClose}
    afterOpenChange={open => { if (open) first.current?.focus(); }}
    footer={<>
      <Button onClick={reset}>恢复默认</Button>
      <Button onClick={onClose}>取消</Button>
      <Button type="primary" onClick={submit}>应用</Button>
    </>}>
    <form onSubmit={e => { e.preventDefault(); submit(); }}>
      <label>{kind === 'boll' ? '周期（2–250）' : '周期（1–250），按显示顺序填写 1–4 个不同整数，用逗号分隔'}
        <Input ref={first} aria-label={name + ' 周期'} value={period} autoComplete="off"
          aria-invalid={issue?.field === 'period'} status={issue?.field === 'period' ? 'error' : undefined}
          onChange={e => { setPeriod(e.target.value); setIssue(undefined); }} />
      </label>
      {kind === 'boll' && <label style={{ display: 'block', marginTop: 12 }}>倍数（0.1–10，最多一位小数）
        <Input ref={second} aria-label="BOLL 倍数" inputMode="decimal" value={multiplier} autoComplete="off"
          aria-invalid={issue?.field === 'multiplier'} status={issue?.field === 'multiplier' ? 'error' : undefined}
          onChange={e => { setMultiplier(e.target.value); setIssue(undefined); }} />
      </label>}
      {issue && <div role="alert" style={{ marginTop: 8, color: '#ef6a72' }}>{issue.error}</div>}
      <button hidden type="submit" />
    </form>
  </Modal>;
}
