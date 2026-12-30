export function FilterNote({ mode, start }: { mode?: string; start?: string }) {
  if (mode === 'legacy') return <>FILTER 沿用原快照的历史过滤规则</>;
  if (mode !== 'run_start_v1') return <>未提供过滤口径</>;
  return <>FILTER 从首次策略计算开始{start ? `（${start}）` : ''}，之前的行情只用于指标预热。</>;
}
