import { useEffect, useRef } from 'react';
import { init, use } from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { benchmarks, membershipNote, type Report } from '@/api/breadth';

use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);
const periods = [5, 20, 60, 250];
const colors = ['#54d4c4', '#7dbaff', '#efb868', '#bb9cf3'];

export default function BreadthTrend({
  report,
  lines,
  benchmark,
  onLines,
  onBenchmark,
}: {
  report: Report;
  lines: number[];
  benchmark: string;
  onLines: (v: number[]) => void;
  onBenchmark: (s: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const { series, benchmarks: points } = report;
  const missing = benchmark && series.some((p) => points[p.date]?.[benchmark] == null);
  useEffect(() => {
    if (!el.current) return;
    const chart = init(el.current);
    const index = (day: string) => points[day]?.[benchmark] ?? null;
    const label = { color: '#a5b5cb', fontSize: 11 };
    chart.setOption({
      animation: false,
      grid: { top: 20, left: 44, right: benchmark ? 64 : 15, bottom: 27 },
      tooltip: {
        trigger: 'axis',
        confine: true,
        renderMode: 'richText',
        formatter: (items: { dataIndex: number }[]) => {
          const day = series[items[0]?.dataIndex];
          if (!day) return '';
          const values = day.summary
            .filter((r) => lines.includes(r.period))
            .map(
              (r) =>
                'MA' +
                r.period +
                '   ' +
                (r.pct == null ? '—' : r.pct.toFixed(1) + '%  (' + r.above + '/' + r.eligible + ')'),
            );
          if (benchmark) values.push(benchmarks[benchmark] + '   ' + (index(day.date) ?? '—') + ' 点');
          return [day.date, membershipNote(day.date, day.membership_date), ...values, day.reason].filter(Boolean).join('\n');
        },
      },
      xAxis: {
        type: 'category',
        data: series.map((d) => d.date),
        boundaryGap: false,
        axisLabel: { ...label, hideOverlap: true, formatter: (v: string) => v.slice(5) },
      },
      yAxis: [
        {
          type: 'value',
          min: 0,
          max: 100,
          interval: 25,
          axisLabel: { ...label, formatter: '{value}%' },
          splitLine: { lineStyle: { color: '#2b3a51' } },
        },
        { type: 'value', show: !!benchmark, scale: true, axisLabel: label, splitLine: { show: false } },
      ],
      series: [
        ...lines.map((n) => ({
          type: 'line',
          showSymbol: false,
          connectNulls: false,
          name: 'MA' + n,
          color: colors[periods.indexOf(n)],
          data: series.map((d) => d.summary.find((r) => r.period === n)?.pct ?? null),
        })),
        ...(benchmark
          ? [
              {
                type: 'line',
                showSymbol: false,
                connectNulls: false,
                yAxisIndex: 1,
                name: benchmarks[benchmark],
                color: '#d1d9e7',
                lineStyle: { type: 'dashed' },
                data: series.map((d) => index(d.date)),
              },
            ]
          : []),
      ],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [series, points, lines, benchmark]);
  return (
    <div className="ma-trend">
      <div className="ma-tools">
        <strong>近 60 个交易日</strong>
        {periods.map((n, i) => (
          <label key={n} style={{ color: colors[i] }}>
            <input
              type="checkbox"
              aria-label={'显示 MA' + n}
              checked={lines.includes(n)}
              onChange={(e) => onLines(e.target.checked ? [...lines, n] : lines.filter((x) => x !== n))}
            />
            MA{n}
          </label>
        ))}
        <label>
          基准{' '}
          <select aria-label="基准指数" value={benchmark} onChange={(e) => onBenchmark(e.target.value)}>
            <option value="">隐藏</option>
            {Object.entries(benchmarks).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ma-chart" ref={el} role="img" aria-label="市场宽度历史趋势图" />
      <div className="market-muted">
        左轴 · 站上比例（%）{benchmark && '　右轴 · 指数收盘（点，虚线）'}
        {missing && (
          <>
            <span>基准指数数据缺失</span>
          </>
        )}
        {series.some((d) => d.status !== 'ready') && '　部分日期样本不全，缺失处断开'}
      </div>
    </div>
  );
}
