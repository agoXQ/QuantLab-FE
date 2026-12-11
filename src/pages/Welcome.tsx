import { Space, Typography } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import RouteButton from '@/components/RouteButton';
import LessonCards from '@/components/LessonCards';
import TrainingKLineChart from '@/components/TrainingKLineChart';
import { sampleBars } from './lessonData';

const previewBars = sampleBars.slice(0, 8);

export default function Welcome() {
  return (
    <>
      <section className="welcome-hero">
        <div>
          <h1>练交易，验证策略</h1>
          <p>用 K 线练习交易决策，用策略回测看懂规则在一段行情里的表现。打开样例就能开始。</p>
          <Space wrap>
            <RouteButton type="primary" size="large" to="/learn/training" icon={<ArrowRightOutlined />}>体验一局 K 线训练</RouteButton>
            <RouteButton size="large" to="/learn/backtest">查看示例回测</RouteButton>
          </Space>
        </div>
        <div className="welcome-preview">
          <h2>训练行情示例（模拟数据）</h2>
          <TrainingKLineChart compactDates bars={previewBars} height={175} />
        </div>
      </section>
      <section className="learn-section">
        <Typography.Title level={2}>新手入门</Typography.Title>
        <LessonCards />
      </section>
    </>
  );
}
