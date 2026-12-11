import { Card, Typography } from 'antd';
import RouteButton from '@/components/RouteButton';
import { lessons } from '@/pages/lessonData';

export default function LessonCards() {
  return (
    <div className="learn-grid">
      {lessons.map(({ id, title, description, action }) => (
        <Card key={id} title={title}>
          <Typography.Paragraph type="secondary">{description}</Typography.Paragraph>
          <RouteButton to={`/learn/${id}`}>{action}</RouteButton>
        </Card>
      ))}
    </div>
  );
}
