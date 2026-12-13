import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  Card,
  Typography,
  Space,
  Button,
  Table,
  Tag,
  DatePicker,
  Select,
  Empty,
  Skeleton,
  Row,
  Col,
  Alert,
  App,
} from 'antd';
import {
  ArrowLeftOutlined,
  PlayCircleOutlined,
  ThunderboltOutlined,
  ExperimentOutlined,
} from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { maExpression, maWindows } from '@/utils/maExample';
import FormulaEditor from '@/components/FormulaEditor';
import FormulaDataNotices from '@/components/FormulaDataNotices';
import { formulaApi, type EvaluateResult } from '@/api/formula';
import { strategyApi } from '@/api/strategy';
import FormulaProfileSelect from '@/components/FormulaProfileSelect';
import { QUANTLAB_PROFILE, isAvailableSavedFormula, formulaProfileLabel, resolveFormulaProfile, type FormulaProfile } from '@/dsl/profile';
import { marketApi, type Security } from '@/api/market';
import { useFormulaStore } from '@/store/formula';
import { RULE_TYPES } from '@/dsl/ruleTypes';
import { ApiError } from '@/api/client';

const { Title, Text, Paragraph } = Typography;

export default function FormulaSandbox() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const formulaStore = useFormulaStore();

  const [params] = useSearchParams();
  const sourceVersionId = Number(params.get('version_id') || 0);
  const sourceVersion = useQuery({
    queryKey: ['strategy-formula-version', sourceVersionId],
    queryFn: () => strategyApi.getVersion(sourceVersionId),
    enabled: sourceVersionId > 0,
  });
  const { data: remoteFormulas = [] } = useQuery({
    queryKey: ['saved-formulas', 'mine'],
    queryFn: () => formulaApi.listSaved({ scope: 'mine', limit: 200 }),
    enabled: !sourceVersionId,
    retry: false,
  });
  const savedFormulas = (remoteFormulas.length > 0 ? remoteFormulas : formulaStore.formulas).filter(isAvailableSavedFormula);
  const window = maWindows.find((days) => String(days) === params.get('window')) ?? 20;
  const [expr, setExpr] = useState(() => params.get('example') === 'ma' ? maExpression(window) : '');
  const [draftProfile, setDraftProfile] = useState<FormulaProfile>(QUANTLAB_PROFILE);
  const [loadedVersionId, setLoadedVersionId] = useState(0);
  const sourceFormula = sourceVersion.data?.can_view_formula === false ? undefined : sourceVersion.data?.formula_text;
  const profile = sourceVersionId ? resolveFormulaProfile(sourceVersion.data?.formula_profile) : draftProfile;
  const sourceReady = !sourceVersionId || (loadedVersionId === sourceVersionId && !!sourceFormula?.trim());
  useEffect(() => {
    if (sourceFormula && loadedVersionId !== sourceVersionId) {
      setExpr(sourceFormula);
      setLoadedVersionId(sourceVersionId);
    }
  }, [sourceFormula, loadedVersionId, sourceVersionId]);

  const [asOf, setAsOf] = useState<Dayjs | null>(dayjs());
  const [selectedUniverse, setSelectedUniverse] = useState<string[]>([]);
  const [universeSearch, setUniverseSearch] = useState('');
  const [presetFormula, setPresetFormula] = useState<string | undefined>();

  const [keyword, setKeyword] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(universeSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [universeSearch]);

  const securities = useQuery({
    queryKey: ['securities', 'search', keyword],
    queryFn: () => marketApi.listSecurities({ limit: 50, keyword: keyword || undefined }),
    staleTime: 300_000,
  });
  const searching = securities.isFetching || keyword !== universeSearch.trim();

  const evaluateMutation = useMutation({
    mutationFn: async (input: { formula: string; formula_profile: FormulaProfile }) => {
      const { formula } = input;
      if (!formula) throw new Error('请输入公式表达式');
      if (selectedUniverse.length === 0) throw new Error('请选择股票池');
      const result = await formulaApi.evaluate({
        ...input,
        universe: selectedUniverse,
        as_of_date: asOf ? asOf.format('YYYY-MM-DD') : undefined,
      });
      if (resolveFormulaProfile(result.formula_profile) !== input.formula_profile) {
        throw new Error('试算返回的口径与所选口径不一致');
      }
      return result;
    },
    onError: (e) => {
      message.error(e instanceof ApiError ? e.message : e instanceof Error ? e.message : '执行失败');
    },
  });

  const currentTrial = evaluateMutation.variables?.formula_profile === profile &&
    evaluateMutation.variables?.formula === expr.trim();
  const result = currentTrial ? evaluateMutation.data : undefined;
  const planTypeLabel: Record<string, { text: string; color: string }> = {
    FILTER: { text: '选股筛选', color: 'green' },
    SIGNAL: { text: '交易信号', color: 'blue' },
    SORT: { text: '排序', color: 'gold' },
    VALUE: { text: '计算值', color: 'purple' },
  };

  const pickPresetFormula = (formulaId: string) => {
    const f = savedFormulas.find((x) => x.id === formulaId);
    if (f) {
      setExpr(f.expression);
      setDraftProfile(resolveFormulaProfile(f.formula_profile));
      setPresetFormula(formulaId);
    }
  };

  const universeOptions = (securities.data?.items ?? []).map((s: Security) => ({
    label: `${s.stock_code} ${s.stock_name}`,
    value: s.stock_code,
  }));

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Space>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/formulas')} style={{ color: '#8b949e' }} />
          <ExperimentOutlined style={{ fontSize: 20, color: '#16c784' }} />
          <Title level={4} style={{ margin: 0 }}>公式试算</Title>
          <Link to="/learn/formula">选股公式教程</Link>
        </Space>
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          loading={evaluateMutation.isPending}
          disabled={!sourceReady}
          onClick={() => evaluateMutation.mutate({ formula: expr.trim(), formula_profile: profile })}
          size="large"
        >
          执行试算
        </Button>
      </div>

      <Row gutter={24}>
        <Col xs={24} md={14}>
          <Card title={<Space><ThunderboltOutlined /> 公式输入</Space>}>
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <div>
                <Text strong style={{ display: 'block', marginBottom: 6 }}>公式口径</Text>
                <FormulaProfileSelect value={profile} onChange={setDraftProfile} disabled={!!sourceVersionId} />
              </div>
              {sourceVersionId > 0 && (
                <Text type="secondary">基于策略版本 #{sourceVersionId}</Text>
              )}
              {sourceVersionId > 0 && (sourceVersion.isError || (sourceVersion.isSuccess && !sourceFormula?.trim())) && (
                <Alert type="error" showIcon title="该版本公式不可用" />
              )}
              {!sourceVersionId && <div>
                <Text type="secondary" style={{ fontSize: 12, marginRight: 8 }}>
                  从公式库加载：
                </Text>
                <Select
                  size="small"
                  placeholder="选择已保存的公式…"
                  style={{ width: '100%', maxWidth: 260 }}
                  value={presetFormula}
                  onChange={pickPresetFormula}
                  options={savedFormulas.map((f) => ({
                    label: `${f.name}（${RULE_TYPES.find((r) => r.type === f.rule_type)?.label ?? f.rule_type}）`,
                    value: f.id,
                  }))}
                  allowClear
                />
              </div>}
              <FormulaEditor
                value={expr}
                profile={profile}
                onChange={setExpr}
                placeholder="输入 DSL 公式表达式，例如：CLOSE > MA(CLOSE,20) AND VOL > MA(VOL,5)"
                height="120px"
              />
              <Paragraph type="secondary" style={{ fontSize: 11, margin: 0 }}>
                公式将针对下方选中的股票池在指定日期执行。选股规则返回筛选结果，排序规则返回排名，表达式返回计算值。
              </Paragraph>
            </Space>
          </Card>
        </Col>

        <Col xs={24} md={10}>
          <Card title={<Space><ExperimentOutlined /> 执行参数</Space>}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div>
                <Text strong style={{ display: 'block', marginBottom: 6 }}>试算日期</Text>
                <DatePicker
                  value={asOf}
                  onChange={setAsOf}
                  style={{ width: '100%' }}
                  placeholder="选择日期"
                />
              </div>
              <div>
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                  股票池（已选 {selectedUniverse.length} 只）
                </Text>
                <Select
                  aria-label="搜索股票代码或名称"
                  mode="multiple"
                  placeholder="输入股票代码或名称"
                  value={selectedUniverse}
                  onChange={setSelectedUniverse}
                  options={searching ? [] : universeOptions}
                  style={{ width: '100%' }}
                  maxTagCount={5}
                  loading={searching}
                  showSearch={{ searchValue: universeSearch, onSearch: setUniverseSearch, filterOption: false }}
                  notFoundContent={searching ? '正在查询…' : securities.isError ? '股票查询失败' : '没有匹配的股票'}
                />
                {securities.isError && !searching && <Button type="link" onClick={() => securities.refetch()}>重试股票查询</Button>}
              </div>
            </Space>
          </Card>
        </Col>
      </Row>

      {currentTrial && evaluateMutation.isError && (
        <Alert
          type="error"
          message="试算失败"
          description={evaluateMutation.error instanceof Error ? evaluateMutation.error.message : '未知错误'}
          showIcon
        />
      )}

      {result && (
        <Card
          role="region"
          aria-label="试算结果"
          title={
            <Space>
              <Text strong>试算结果</Text>
              <Tag bordered={false}>{formulaProfileLabel(result.formula_profile)}</Tag>
              <Tag bordered={false} color={planTypeLabel[result.plan_type]?.color ?? 'default'}>
                {planTypeLabel[result.plan_type]?.text ?? result.plan_type}
              </Tag>
            </Space>
          }
          extra={<Text style={{ fontSize: 11, color: '#8b949e' }}>hash: {result.formula_hash?.slice(0, 16)}…</Text>}
        >
          <FormulaDataNotices result={result} />
          <ResultTable result={result} />
        </Card>
      )}
    </Space>
  );
}

function ResultTable({ result }: { result: EvaluateResult }) {
  // FILTER / SIGNAL → selection list; SORT → ranking with scores;
  // VALUE → computed values.
  if (result.selection && result.selection.length > 0) {
    const data = result.selection.map((code, i) => ({ key: code, rank: i + 1, stock_code: code }));
    return (
      <Table
          scroll={{ x: 'max-content' }}
        dataSource={data}
        columns={[
          { title: '#', dataIndex: 'rank', width: 60, render: (r: number) => <Text style={{ fontFamily: 'monospace', color: r <= 3 ? '#f0b90b' : '#8b949e' }}>{r}</Text> },
          { title: '股票代码', dataIndex: 'stock_code', render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c}</Text> },
        ]}
        pagination={false}
        size="small"
        locale={{ emptyText: <Empty description="无选股结果" /> }}
      />
    );
  }

  if (result.ranking && result.ranking.length > 0) {
    return (
      <Table
          scroll={{ x: 'max-content' }}
        dataSource={result.ranking.map((r, i) => ({ ...r, key: r.stock_code, rank: i + 1 }))}
        columns={[
          { title: '排名', dataIndex: 'rank', width: 60, render: (r: number) => <Text style={{ fontFamily: 'monospace', color: r <= 3 ? '#f0b90b' : '#8b949e' }}>{r}</Text> },
          { title: '股票代码', dataIndex: 'stock_code', render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c}</Text> },
          { title: '评分', dataIndex: 'score', align: 'right' as const, render: (s: number) => <Text style={{ fontFamily: 'monospace', color: '#16c784' }}>{s.toFixed(4)}</Text> },
        ]}
        pagination={false}
        size="small"
        locale={{ emptyText: <Empty description="无排序结果" /> }}
      />
    );
  }

  if (result.string_values?.length) {
    return (
      <Table
        rowKey="stock_code"
        dataSource={result.string_values}
        columns={[
          { title: '股票代码', dataIndex: 'stock_code' },
          { title: '计算值', dataIndex: 'value', render: (value: string | null) => value ?? '数据不足' },
        ]}
        pagination={false}
        size="small"
      />
    );
  }

  if (result.values && result.values.length > 0) {
    return (
      <Table
          scroll={{ x: 'max-content' }}
        dataSource={result.values.map((v) => ({ ...v, key: v.stock_code }))}
        columns={[
          { title: '股票代码', dataIndex: 'stock_code', render: (c: string) => <Text style={{ fontFamily: 'monospace' }}>{c}</Text> },
          { title: '计算值', dataIndex: 'value', align: 'right' as const, render: (v: number | null) => <Text style={{ fontFamily: 'monospace' }}>{v == null ? '数据不足' : v.toFixed(4)}</Text> },
        ]}
        pagination={false}
        size="small"
        locale={{ emptyText: <Empty description="无计算结果" /> }}
      />
    );
  }

  return <Empty description="公式执行完成，但无结果返回" style={{ padding: 32 }} />;
}
