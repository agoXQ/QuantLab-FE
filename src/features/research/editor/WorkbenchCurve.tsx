import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { PerformanceReport } from '@/types';
import { compare } from './policy';
echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);
export default function WorkbenchCurve({
  first,
  second,
}: {
  first: PerformanceReport;
  second?: PerformanceReport;
}) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = node.current!;
    const chart = echarts.init(el, 'dark');
    const points = compare(first.equity_curve ?? [], second?.equity_curve ?? []);
    const series = (key: 'first' | 'second', report: PerformanceReport) => ({
      type: 'line',
      name: '任务 #' + report.job_id,
      showSymbol: points.length === 1,
      connectNulls: false,
      data: points.map((p) => (p[key] === null ? null : Number((p[key] * 100).toFixed(3)))),
    });
    chart.setOption({
      backgroundColor: 'transparent',
      color: ['#44dfaa', '#77abff'],
      legend: { top: 0 },
      tooltip: { trigger: 'axis' },
      grid: { top: 40, left: 64, right: 24, bottom: 32 },
      xAxis: { type: 'category', boundaryGap: false, data: points.map((p) => p.date) },
      yAxis: { type: 'value', scale: true, axisLabel: { formatter: '{value}%' } },
      series: second ? [series('first', first), series('second', second)] : [series('first', first)],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [first, second]);
  return <div ref={node} style={{ height: 240 }} aria-label="累计收益率曲线" />;
}
