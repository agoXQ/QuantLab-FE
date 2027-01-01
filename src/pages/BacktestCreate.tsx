import { FilterNote } from '@/features/FilterNote';
import { useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Card,
  Form,
  Input,
  DatePicker,
  Button,
  Typography,
  Space,
  Skeleton,
  Empty,
  Descriptions,
  App,
  Row,
  Col,
  Radio,
  Select,
} from 'antd';
import { ArrowLeftOutlined, PlayCircleOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { strategyApi } from '@/api/strategy';
import { useTokenStore } from '@/store/auth';
import { useStrategyVersions } from '@/features/research/useStrategyVersions';
import { parseVersion } from '@/features/research/strategyReview';
import { versionLabel } from '@/features/research/hub';
import { backtestApi } from '@/api/backtest';
import { ApiError } from '@/api/client';
import { formulaProfileLabel } from '@/dsl/profile';

const { Title, Text, Paragraph } = Typography;

const { RangePicker } = DatePicker;

interface RangeValues {
  range: [Dayjs, Dayjs];
  execution_mode: 'trading' | 'rebalance';
  rebalance_period: 'daily' | 'weekly' | 'monthly';
}

function submissionWarning(error: Error | null) {
  if (error instanceof ApiError && error.status === 403) return '当前账号无权使用此策略版本';
  if (error?.message.includes('DEPENDENCY_UNVERIFIED')) {
    return error.message.split('DEPENDENCY_UNVERIFIED').pop()?.trim() || '依赖数据尚未通过回测验证';
  }
  if (error?.message.includes('OPENING_EVIDENCE_MISSING')) return '开盘限价证据不足';
  if (error?.message.includes('PREVIEW_CHANGED')) return '预检条件已变化';
  return null;
}

export default function BacktestCreate({ strategyId }: { strategyId?: number }) {
  const [dialogVersion, setDialogVersion] = useState<string | null>(null);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const sid = strategyId ?? Number(id);
  const uid = useTokenStore(state => state.userId);
  const requestedVersion = strategyId ? (dialogVersion ? Number(dialogVersion) : undefined) : parseVersion(searchParams);
  const [form] = Form.useForm<RangeValues>();

  const { data: strategy, isLoading } = useQuery({
    queryKey: ['strategy', sid, uid],
    queryFn: () => strategyApi.get(sid),
    enabled: !!sid,
  });

  const { versions, active: selectedVersion, loading: versionsLoading, error, retry: retryVersions, pin } =
    useStrategyVersions(sid, strategy, requestedVersion);
  const versionsError = !!error && !(error instanceof ApiError && [401, 403, 404].includes(error.status));
  const missingVersion = requestedVersion !== undefined && !versionsLoading && !selectedVersion;
  const changeVersion = (versionId: number) => {
    pin();
    if (createMutation.isError) createMutation.reset();
    if (strategyId) return setDialogVersion(String(versionId));
    const params = new URLSearchParams(searchParams);
    params.set('version_id', String(versionId));
    setSearchParams(params, { replace: true });
  };

  const createMutation = useMutation({
    mutationFn: async (v: RangeValues) => {
      if (!selectedVersion || selectedVersion.can_execute_strategy === false || versionsError) throw new Error('请选择可用的策略版本');
      if (strategyId && requestedVersion === undefined) setDialogVersion(String(selectedVersion.id));
      const start = v.range[0].format('YYYY-MM-DD');
      const end = v.range[1].format('YYYY-MM-DD');
      const jobId = await backtestApi.create({
        strategy_id: sid,
        version_id: selectedVersion.id,
        start_date: start,
        end_date: end,
        ...(selectedVersion.trading_plan?.version === 2
          ? { require_plan_version: 2 }
          : { execution_mode: v.execution_mode, rebalance_period: v.rebalance_period }),
      });
      if (!jobId || jobId <= 0) {
        throw new Error('回测任务创建失败，后端未返回有效任务 ID');
      }
      return jobId;
    },
    onSuccess: (jobId) => {
      qc.invalidateQueries({ queryKey: ['backtests'] });
      qc.invalidateQueries({ queryKey: ['strategy-backtests', sid, uid] });
      qc.invalidateQueries({ queryKey: ['research-assets', uid] });
      message.success('回测任务已创建');
      navigate(`/backtests/${jobId}`);
    },
    onError: (e) => {
      if (submissionWarning(e)) return;
      message.error(e instanceof ApiError ? e.message : e instanceof Error ? e.message : '创建失败');
    },
  });

  const warning = submissionWarning(createMutation.error);
  if (isLoading) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (!strategy) return <Empty description="策略不存在" />;

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {!strategyId && <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(`/strategies/${sid}`)} style={{ color: '#8b949e' }}>
        返回
      </Button>}

      <Row className="panel-pair" gutter={[24, 12]}>
        <Col xs={24} md={15}>
          <Card title={<Title level={5} style={{ margin: 0 }}>新建回测</Title>}>
            <Paragraph type="secondary" style={{ fontSize: 12 }}>
              选择回测区间和执行模型。默认交易型策略只在买入/卖出信号触发时交易；组合轮动模式按调仓频率做目标池再平衡。
            </Paragraph>
            <Form
              form={form}
              onFinish={(values) => createMutation.mutate(values)}
              layout="vertical"
              requiredMark
              initialValues={{
                range: [dayjs().subtract(3, 'year'), dayjs()],
                execution_mode: 'trading',
                rebalance_period: 'weekly',
              }}
            >
              <Form.Item
                name="range"
                label="回测区间"
                rules={[{ required: true, message: '请选择回测区间' }]}
              >
                <RangePicker style={{ width: '100%' }} />
              </Form.Item>
              {/\bFILTER\s*\(/i.test(JSON.stringify(selectedVersion ?? {})) && (
                <Alert type="info" showIcon title={<FilterNote mode="run_start_v1" />} />
              )}
              {selectedVersion?.trading_plan?.version === 2 ? (
                <Alert type="info" showIcon title="使用所选版本的交易计划和调仓规则" />
              ) : <>
              <Form.Item
                name="execution_mode"
                label="回测模型"
                tooltip="交易型适合形态/买卖信号策略；组合轮动适合因子选股和定期调仓策略。"
                rules={[{ required: true, message: '请选择回测模型' }]}
              >
                <Radio.Group
                  optionType="button"
                  buttonStyle="solid"
                  options={[
                    { label: '交易型策略（默认）', value: 'trading' },
                    { label: '组合轮动/再平衡', value: 'rebalance' },
                  ]}
                />
              </Form.Item>
              <Form.Item shouldUpdate={(prev, cur) => prev.execution_mode !== cur.execution_mode} noStyle>
                {({ getFieldValue }) => (
                  <Form.Item
                    name="rebalance_period"
                    label="调仓频率"
                    tooltip="仅组合轮动/再平衡模式生效。"
                  >
                    <Select
                      disabled={getFieldValue('execution_mode') !== 'rebalance'}
                      options={[
                        { label: '每日', value: 'daily' },
                        { label: '每周', value: 'weekly' },
                        { label: '每月', value: 'monthly' },
                      ]}
                    />
                  </Form.Item>
                )}
              </Form.Item>
              </>}
              <Alert type="info" showIcon style={{ marginBottom: 16 }} title="先卖后买，按开盘实际可用资金结算"
                description="未卖出的持仓继续占用名额。普通买单按含费后可支付的整手数缩量，不足一手时拒单。策略另有严格限制时按其执行。" />
              {warning && (
                <Alert type="warning" showIcon style={{ marginBottom: 16 }}
                  title={warning}
                  description="请核对策略版本和日期后重新提交。本次输入已保留。" />
              )}
              <Form.Item>
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined />}
                  loading={createMutation.isPending}
                  disabled={!selectedVersion || selectedVersion.can_execute_strategy === false || versionsError}
                  htmlType="submit"
                >
                  开始回测
                </Button>
              </Form.Item>
            </Form>
          </Card>
        </Col>

        <Col xs={24} md={9}>
          <Card title={<Text strong>策略概览</Text>}>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="名称">{strategy.title}</Descriptions.Item>
              <Descriptions.Item label="分类">{strategy.category || '—'}</Descriptions.Item>
              <Descriptions.Item label="创建时间">
                {dayjs.unix(strategy.created_at).format('YYYY-MM-DD')}
              </Descriptions.Item>
            </Descriptions>
            <Space direction="vertical" size={8} style={{ width: '100%', marginTop: 16 }}>
              <label htmlFor="backtest-version">回测版本</label>
              <Select
                id="backtest-version"
                value={selectedVersion?.id}
                onChange={changeVersion}
                loading={versionsLoading}
                placeholder="选择策略版本"
                options={(versions ?? []).map(({ id, version_no }) => ({
                  value: id,
                  label: versionLabel(version_no, id),
                }))}
                style={{ width: '100%' }}
              />
              {versionsError ? (
                <Alert type="error" showIcon title="版本加载失败" action={<Button onClick={() => retryVersions()}>重试</Button>} />
              ) : missingVersion ? (
                <Alert type="warning" showIcon title="链接中的策略版本不可用，请重新选择" />
              ) : !versionsLoading && versions.length === 0 && (
                <Alert type="info" showIcon title="该策略尚无可用版本，请先保存一个版本" />
              )}
            </Space>
            {selectedVersion && (
              <Descriptions size="small" column={1} style={{ marginTop: 12 }}>
                <Descriptions.Item label="公式口径">{formulaProfileLabel(selectedVersion.formula_profile)}</Descriptions.Item>
              </Descriptions>
            )}
            {selectedVersion && selectedVersion.can_view_formula !== true ? (
              <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
                暂无权限查看该版本公式明文，但可以按版本权限创建回测任务。
              </Paragraph>
            ) : selectedVersion?.formula_text && (
              <>
                <Text strong style={{ display: 'block', margin: '12px 0 6px' }}>
                  公式预览
                </Text>
                <pre
                  style={{
                    background: '#0d1117',
                    border: '1px solid #21262d',
                    borderRadius: 6,
                    padding: 12,
                    fontSize: 12,
                    fontFamily: "'JetBrains Mono', monospace",
                    color: '#16c784',
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    maxHeight: 200,
                    overflow: 'auto',
                  }}
                >
                  {selectedVersion.formula_text}
                </pre>
              </>
            )}
          </Card>
        </Col>
      </Row>
    </Space>
  );
}
