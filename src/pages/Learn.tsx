import Statistic from '@/components/ResponsiveStatistic';
import { lazy, Suspense, useState } from 'react';
import { Button, Card, Empty, Segmented, Space, Spin, Typography } from 'antd';
import { Link, useParams } from 'react-router-dom';
import RouteButton from '@/components/RouteButton';
import LessonCards from '@/components/LessonCards';
import TrainingKLineChart from '@/components/TrainingKLineChart';
import { maExpression, maWindows } from '@/utils/maExample';
import { lessons, sampleBars, sampleBuyIndex, sampleFeeRate, sampleInitialCash, sampleQuantity, sampleSellIndex } from './lessonData';

const EquityChart = lazy(() => import('@/components/EquityChart'));
const { Title, Paragraph, Text } = Typography;
const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const percentage = (rate: number) => `${(rate * 100).toFixed(2)}%`;

function TrainingLesson() {
  const [index, setIndex] = useState(5);
  const [orders, setOrders] = useState<{ index: number; side: '买入' | '卖出' }[]>([]);
  const holding = orders.length % 2 === 1;
  const finished = index === sampleBars.length - 1;
  const close = sampleBars[index].close;
  const fees = orders.reduce((total, order) => total + sampleBars[order.index].close * sampleQuantity * sampleFeeRate, 0);
  const cash = orders.reduce((balance, order) => {
    const amount = sampleBars[order.index].close * sampleQuantity;
    return balance + (order.side === '买入' ? -amount : amount);
  }, sampleInitialCash) - fees;
  const profit = cash + (holding ? close * sampleQuantity : 0) - sampleInitialCash;

  return (
    <>
      <Card title="试玩步骤">
        <ol className="learn-steps">
          <li>观察已揭开的 K 线，按当前收盘价模拟买入 100 股。</li>
          <li>点「下一根 K 线」继续，判断何时卖出。每次成交收取 0.1% 的演示手续费。</li>
          <li>到最后一根时查看净盈亏。剩余持仓按最后的收盘价计入结果。</li>
        </ol>
      </Card>
      <Card title="K 线试玩" extra={<Text type="secondary">教学模拟行情</Text>}>
        <TrainingKLineChart compactDates bars={sampleBars.slice(0, index + 1)} height={260} />
        <div className="learn-metrics" aria-live="polite">
          <Statistic title="当前收盘价" value={money.format(close)} />
          <Statistic title="持仓" value={holding ? sampleQuantity : 0} suffix="股" />
          <Statistic title="净盈亏" value={money.format(profit)} />
        </div>
        <Paragraph type="secondary" style={{ marginBlock: 12 }}>第 {index + 1} / {sampleBars.length} 根 · 已付手续费 {money.format(fees)}</Paragraph>
        <Space wrap>
          <Button disabled={holding || finished} onClick={() => setOrders([...orders, { index, side: '买入' }])}>买入 100 股</Button>
          <Button disabled={!holding || finished} onClick={() => setOrders([...orders, { index, side: '卖出' }])}>卖出 100 股</Button>
          <Button type="primary" disabled={finished} onClick={() => setIndex(index + 1)}>下一根 K 线</Button>
          <Button onClick={() => { setOrders([]); setIndex(5); }}>重新开始</Button>
        </Space>
        {finished && <Paragraph style={{ marginTop: 16 }} role="status">本局完成，收益率 {percentage(profit / sampleInitialCash)}。</Paragraph>}
        {orders.length > 0 && <ul className="learn-steps" style={{ marginTop: 12 }}>
          {orders.map((order, position) => <li key={position}>{sampleBars[order.index].trade_date} {order.side} 100 股，成交价 {money.format(sampleBars[order.index].close)}</li>)}
        </ul>}
      </Card>
      <Card>
        <Paragraph>正式训练可以保留交易记录，并在结束后复盘。</Paragraph>
        <RouteButton type="primary" to="/trainings">进入正式训练</RouteButton>
      </Card>
    </>
  );
}

const buyAmount = sampleBars[sampleBuyIndex].close * sampleQuantity;
const sellAmount = sampleBars[sampleSellIndex].close * sampleQuantity;
const buyFee = buyAmount * sampleFeeRate;
const sellFee = sellAmount * sampleFeeRate;
const netProfit = sellAmount - buyAmount - buyFee - sellFee;
const equityPoints = sampleBars.map((bar, index) => {
  let equity = sampleInitialCash;
  if (index >= sampleSellIndex) equity += netProfit;
  else if (index >= sampleBuyIndex) equity += bar.close * sampleQuantity - buyAmount - buyFee;
  return { trade_date: bar.trade_date, nav: equity / sampleInitialCash, return_rate: equity / sampleInitialCash - 1 };
});
const drawdown = equityPoints.reduce(({ peak, max }, point) => {
  const nextPeak = Math.max(peak, point.nav);
  return { peak: nextPeak, max: Math.max(max, 1 - point.nav / nextPeak) };
}, { peak: 1, max: 0 }).max;

function BacktestLesson() {
  return (
    <>
      <Card title="样例设置">
        <Paragraph>以 {money.format(sampleInitialCash)} 起步。规则固定在第 {sampleBuyIndex + 1} 根 K 线收盘时买入 {sampleQuantity} 股，第 {sampleSellIndex + 1} 根收盘时卖出，每笔手续费 0.1%。</Paragraph>
        <Text type="secondary">{sampleBars[0].trade_date} 至 {sampleBars.at(-1)?.trade_date} · 教学模拟行情</Text>
      </Card>
      <Card title="回测结果">
        <div className="learn-metrics">
          <Statistic title="累计收益率" value={percentage(netProfit / sampleInitialCash)} />
          <Statistic title="最大回撤" value={percentage(drawdown)} />
          <Statistic title="净盈亏" value={money.format(netProfit)} />
        </div>
        <Suspense fallback={<Spin />}><EquityChart points={equityPoints} height={200} /></Suspense>
        <ol className="learn-steps">
          <li>净值从 1 开始，累计收益率表示期末资产相对起始资金的变化。</li>
          <li>最大回撤是净值从前期高点到随后低点的最大跌幅。</li>
          <li>对照下方成交明细，核对价格差和手续费如何产生净盈亏。</li>
        </ol>
      </Card>
      <Card title="成交明细">
        <ul className="learn-steps">
          <li>{sampleBars[sampleBuyIndex].trade_date} 买入 {sampleQuantity} 股，成交价 {money.format(sampleBars[sampleBuyIndex].close)}，费用 {money.format(buyFee)}。</li>
          <li>{sampleBars[sampleSellIndex].trade_date} 卖出 {sampleQuantity} 股，成交价 {money.format(sampleBars[sampleSellIndex].close)}，费用 {money.format(sellFee)}。</li>
        </ul>
      </Card>
      <Card>
        <Paragraph>试着选一条策略，在详情页点「用此策略回测」。系统会预选策略版本，你可以再调整回测日期。</Paragraph>
        <RouteButton type="primary" to="/strategies">选择策略运行回测</RouteButton>
      </Card>
    </>
  );
}

const formulaSamples = [
  { name: '样例 A', close: 10.4, averages: { 5: 10.6, 10: 10.3, 20: 10.1 } },
  { name: '样例 B', close: 18.7, averages: { 5: 18.5, 10: 18.9, 20: 19.0 } },
  { name: '样例 C', close: 12.3, averages: { 5: 12.6, 10: 12.5, 20: 12.4 } },
];

function FormulaLesson() {
  const [window, setWindow] = useState<(typeof maWindows)[number]>(20);
  return (
    <>
      <Card title="公式示例">
        <ol className="learn-steps">
          <li><code>CLOSE</code> 取当前收盘价，<code>MA(CLOSE, 20)</code> 取最近 20 根 K 线的平均收盘价。</li>
          <li>切换均线周期，观察同一组股票的入选结果。</li>
          <li>进入公式沙盒后，可用刚才的公式选择日期和实际股票池。</li>
        </ol>
        <code className="learn-formula">{maExpression(window)}</code>
        <Segmented aria-label="均线周期" value={window} options={maWindows.map((days) => ({ value: days, label: `${days} 日均线` }))} onChange={setWindow} />
      </Card>
      <Card title="样例股票池" extra={<Text type="secondary">教学模拟数据</Text>}>
        <ul className="learn-steps" aria-live="polite">
          {formulaSamples.map(({ name, close, averages }) => (
            <li key={name}>{name} · 收盘 {close.toFixed(2)} 元 · 均线 {averages[window].toFixed(2)} 元 · <Text strong>{close > averages[window] ? '入选' : '未入选'}</Text></li>
          ))}
        </ul>
      </Card>
      <Card><RouteButton type="primary" to={`/formulas/sandbox?example=ma&window=${window}`}>带入公式沙盒</RouteButton></Card>
    </>
  );
}

export default function Learn() {
  const { topic } = useParams();
  const lesson = lessons.find(({ id }) => id === topic);
  if (!topic) return <>
    <Title>入门教程</Title>
    <LessonCards />
  </>;
  if (!lesson) return <Empty description="这篇教程不存在"><Link to="/learn">查看全部教程</Link></Empty>;
  return (
    <article className="learn-topic">
      <Link to="/learn">全部教程</Link>
      <div><Title>{lesson.title}</Title><Paragraph className="learn-intro">{lesson.description}</Paragraph></div>
      {lesson.id === 'training' && <TrainingLesson />}
      {lesson.id === 'backtest' && <BacktestLesson />}
      {lesson.id === 'formula' && <FormulaLesson />}
    </article>
  );
}
