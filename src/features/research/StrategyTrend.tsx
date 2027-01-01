import { useId, useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpOutlined, DownOutlined } from '@ant-design/icons';
import { sampledTrend } from './strategyReview';
import { Spark } from './Metrics';
import { transient, useTrendData, type useTrendSelection } from './useStrategyTrend';
import { percent, signed, type Mode } from './trendModel';
import TrendPlot from './TrendPlot';

type Selection = ReturnType<typeof useTrendSelection>;
type Props = {
  control: Selection;
  source: NonNullable<Selection['source']>;
  label: string;
  restrict: (value: boolean) => void;
};
export default function StrategyTrend({ source: { job, summary }, control, label, restrict }: Props) {
  const contentId = useId();
  const { expanded, mode, setMode, ref, toggle, chosen, reset, locator } = control;
  const [notFound, setNotFound] = useState(false);
  const { report, benchmark, series, enabled, trend, restricted } = useTrendData(job, mode, expanded);
  useLayoutEffect(() => {
    if (restricted) restrict(true);
  }, [restricted, restrict]);
  if (restricted) return null;

  const temporary = transient(report.error);
  const sample = temporary ? sampledTrend(job, summary) : undefined;
  const failed = enabled && benchmark.isError;
  const pending = enabled && benchmark.isPending;
  const values = failed || pending ? undefined : series?.values;
  const end = values?.at(-1);
  const rate = end == null ? undefined : end / job.initial_capital - 1;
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
            onClick={toggle}
          >
            资产走势 <DownOutlined rotate={expanded ? 180 : 0} />
          </button>
        </h3>
        <span className="context">{label}</span>
        <button
          className="locate"
          aria-label={'定位回测 #' + job.id}
          onClick={() => setNotFound(!locator.current?.(job.id))}
        >
          #{job.id} <ArrowUpOutlined />
        </button>
        <span className="faint">{chosen ? '手动选择' : '最近完成'}</span>
        {chosen && (
          <button className="plain mint" onClick={reset}>
            回到最新
          </button>
        )}
        <span className="faint period">{range}</span>
        <Link className="link push" to={'/backtests/' + job.id}>
          查看报告 <ArrowUpOutlined rotate={45} />
        </Link>
      </div>
      {notFound && (
        <div role="status" className="hint">
          当前范围内找不到该回测记录
        </div>
      )}
      <div hidden={!expanded} id={contentId} className="trend-body">
        <div className="trend-range">{range}</div>
        {expanded &&
          (trend ? (
            <>
              <div className="trend-key">
                <span className="asset-key">总资产（万元）</span>
                <span>
                  累计收益{' '}
                  <b className={trend.totalReturn < 0 ? 'neg' : 'mint'}>{percent(trend.totalReturn)}</b>
                </span>
                <span className="end-dd">
                  期末回撤 <b>{percent(trend.endDrawdown)}</b>
                </span>
                <label className="baseline">
                  <select
                    aria-label="叠加基线"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as Mode)}
                  >
                    <option value="market">沪深300</option>
                    <option value="cash">初始资金</option>
                    <option value="off">不叠加</option>
                  </select>
                  {mode === 'market' && end != null && percent(rate)}
                </label>
                {mode === 'market' && rate != null && (
                  <span>
                    超额 <b>{signed((trend.totalReturn - rate) * 100)} 个百分点</b>
                  </span>
                )}
                {mode === 'cash' && end != null && (
                  <span>盈亏 {signed((trend.points[trend.last].total_asset - end) / 10000)} 万</span>
                )}
              </div>
              {trend.mismatch && <div role="status">回撤口径不一致，最大回撤以报告为准</div>}
              {failed ? (
                <div role="status">
                  指数行情暂不可用{' '}
                  <button className="plain mint" onClick={() => benchmark.refetch()}>
                    重试指数
                  </button>
                </div>
              ) : pending ? (
                <div role="status">正在读取指数行情…</div>
              ) : (
                series?.notice && <div role="status">{series.notice}</div>
              )}
              <TrendPlot
                key={mode}
                trend={trend}
                mode={mode}
                values={values}
                label={label + ' 回测 #' + job.id + ' 总资产走势'}
              />
              <details>
                <summary>基线和指标怎么算？</summary>
                涨幅和回撤按先后交易日的总资产计算，时长按自然日计算。沪深300
                用当前已发布的收盘价，按报告首日折算为相同本金。超额为策略与指数累计收益率之差，单位为百分点。
              </details>
            </>
          ) : report.isFetching ? (
            '正在加载报告…'
          ) : temporary ? (
            <>
              <div role="status">
                报告暂时不可用{sample ? '，仅展示采样数据' : ''}{' '}
                <button className="plain mint" onClick={() => report.refetch()}>
                  重试报告
                </button>
              </div>
              {sample && (
                <>
                  <Spark
                    lines={[sample.points]}
                    label={label + ' 回测 #' + job.id + ' 总资产走势（采样）'}
                    area
                  />
                  <div className="legend">
                    <span>区间起点</span>
                    <span>总资产采样 · 非逐日净值</span>
                    <span>区间末段</span>
                  </div>
                </>
              )}
            </>
          ) : (
            <div role="status">报告数据不足，无法计算走势</div>
          ))}
      </div>
    </section>
  );
}
