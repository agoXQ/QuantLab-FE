import { Button, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';

const { Title, Text } = Typography;

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <main style={{
      minHeight: '100dvh', background: '#0b0e11', padding: 20,
      display: 'grid', alignContent: 'center', justifyItems: 'center', gap: 16,
    }}>
      <Title style={{ color: '#e6edf3', margin: 0 }}>404</Title>
      <Text style={{ color: '#adbdcb' }}>页面不存在</Text>
      <Button
        type="primary"
        onClick={() => navigate('/')}
        style={{ minHeight: 44, color: '#032c21', background: '#46dbab', fontWeight: 600 }}
      >
        返回首页
      </Button>
    </main>
  );
}
