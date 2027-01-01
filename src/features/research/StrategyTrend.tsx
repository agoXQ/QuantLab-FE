import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpOutlined, DownOutlined } from '@ant-design/icons';
import { Spark } from './Metrics';
import type { assetTrend } from './strategyReview';

type Props = NonNullable<ReturnType<typeof assetTrend>> & { label: string };

export default function StrategyTrend({ job, points, label }: Props) {
  const contentId = useId();
  const ref = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);
  const [manual, setManual] = useState<boolean>();
  const expanded = manual ?? wide;
  useLayoutEffect(() => {
    const container = ref.current?.closest('.strategy-detail');
    if (!container) return;
    // Match the detail container, not the viewport (the sidebar can change width).
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1000));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const range = job.start_date + ' 至 ' + job.end_date;
  return (
    <section className="strategy-trend" ref={ref}>
      <div className="title">
        <h3>
          <button
            className="plain"
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setManual(!expanded)}
          >
            资产走势 <DownOutlined rotate={expanded ? 180 : 0} />
          </button>
        </h3>
        <span className="context">{label}</span>
        <span className="faint">最近完成 · #{job.id}</span>
        <span className="faint period">{range} · 采样数据</span>
        <Link className="link push" to={'/backtests/' + job.id}>
          查看报告 <ArrowUpOutlined rotate={45} />
        </Link>
      </div>
      <div id={contentId} hidden={!expanded} className="trend-body">
        <div className="trend-range">{range} · 采样数据</div>
        <Spark lines={[points]} label={label + ' 回测 #' + job.id + ' 总资产走势（采样）'} area />
        <div className="legend">
          <span>区间起点</span>
          <span>总资产采样 · 非逐日净值</span>
          <span>区间末段</span>
        </div>
      </div>
    </section>
  );
}
