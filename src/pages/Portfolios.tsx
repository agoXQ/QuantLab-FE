import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Card,
  Grid,
  Table,
  Typography,
  Space,
  Button,
  Empty,
  Skeleton,
  Tag,
  Modal,
  Form,
  Input,
  App,
} from 'antd';
import { FundOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { portfolioApi } from '@/api/portfolio';
import { useTokenStore } from '@/store/auth';
import { ApiError } from '@/api/client';
import type { Portfolio } from '@/types';

const { Title, Text } = Typography;

const visibilityLabels: Record<number, { text: string; color: string }> = {
  1: { text: '私密', color: 'default' },
  2: { text: '公开', color: 'green' },
  3: { text: '不列出', color: 'orange' },
};

export default function Portfolios() {
  const navigate = useNavigate();
  const mobile = !Grid.useBreakpoint().md;
  const qc = useQueryClient();
  const userId = useTokenStore((s) => s.userId);
  const { message } = App.useApp();
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm<{ name: string; description: string }>();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['portfolios', userId],
    queryFn: () => portfolioApi.list({ owner_id: userId ?? undefined, limit: 50 }),
    staleTime: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: async (v: { name: string; description?: string }) => {
      const id = await portfolioApi.create({ name: v.name, description: v.description, visibility: 'private' });
      if (!id || id <= 0) throw new Error('组合创建暂不可用');
      return id;
    },
    onSuccess: (pid) => {
      qc.invalidateQueries({ queryKey: ['portfolios'] });
      message.success('组合已创建');
      setCreateOpen(false);
      form.resetFields();
      navigate(`/portfolios/${pid}`);
    },
    onError: (e) => message.error(e instanceof ApiError ? '创建组合失败，请重试' : e instanceof Error ? e.message : '创建失败'),
  });

  const columns = [
    {
      title: '组合名称',
      dataIndex: 'name',
      render: (name: string, r: Portfolio) => (
        <Link to={`/portfolios/${r.id}`} onClick={(event) => event.stopPropagation()} style={{ color: '#e6edf3', fontWeight: 500 }}>
          {name}
        </Link>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      ellipsis: true,
      render: (d: string) => <Text style={{ color: '#8b949e' }}>{d || '—'}</Text>,
    },
    {
      title: '策略数',
      dataIndex: 'items',
      width: 90,
      align: 'right' as const,
      render: (items: Portfolio['items']) => items?.length ?? 0,
    },
    {
      title: '可见性',
      dataIndex: 'visibility',
      width: 90,
      render: (v: number) => {
        const meta = visibilityLabels[v] ?? { text: '—', color: 'default' };
        return <Tag bordered={false} color={meta.color}>{meta.text}</Tag>;
      },
    },
    {
      title: '更新时间',
      dataIndex: 'updated_at',
      width: 150,
      render: (t: number) => (t ? dayjs.unix(t).format('YYYY-MM-DD') : '—'),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Space>
          <FundOutlined style={{ fontSize: 20, color: '#16c784' }} />
          <Title level={4} style={{ margin: 0 }}>我的组合</Title>
        </Space>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          新建组合
        </Button>
      </div>

      <Card styles={{ body: { padding: 0 } }}>
        {isLoading ? (
          <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />
        ) : isError ? (
          <Alert type="error" showIcon title="组合列表加载失败" action={<Button onClick={() => refetch()}>重试</Button>} />
        ) : data && data.items.length > 0 ? (
          <Table
            scroll={mobile ? undefined : { x: 'max-content' }}
            dataSource={data.items}
            showHeader={!mobile}
            columns={mobile ? [{ key: 'summary', render: (_, r: Portfolio) => (
              <article className="mobile-record">
                <div className="mobile-record-heading">
                  <Link className="mobile-record-title" onClick={(event) => event.stopPropagation()} to={`/portfolios/${r.id}`}>{r.name}</Link>
                  <Tag color={visibilityLabels[r.visibility]?.color}>{visibilityLabels[r.visibility]?.text}</Tag>
                </div>
                <Text type="secondary">{r.items?.length ?? 0} 条策略</Text>
              </article>
            ) }] : columns}
            rowKey="id"
            pagination={{ pageSize: 20, showSizeChanger: false }}
            size="middle"
            onRow={(r) => ({ onClick: () => navigate(`/portfolios/${r.id}`), style: { cursor: 'pointer' } })}
          />
        ) : (
          <Empty description="还没有组合，可以把多条策略放在一起并分配权重" style={{ padding: 32 }}>
            <Button type="primary" onClick={() => setCreateOpen(true)}>创建第一个组合</Button>
          </Empty>
        )}
      </Card>

      <Modal
        title="新建组合"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        confirmLoading={createMutation.isPending}
        onOk={() => form.submit()}
        okText="创建"
      >
        <Form form={form} layout="vertical" requiredMark onFinish={(values) => createMutation.mutate(values)}>
          <Form.Item name="name" label="组合名称" rules={[{ required: true, whitespace: true, message: '请输入组合名称' }, { max: 60, message: '组合名称最多 60 个字符' }]}>
            <Input placeholder="例如：价值成长组合" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} placeholder="组合投资目标" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
