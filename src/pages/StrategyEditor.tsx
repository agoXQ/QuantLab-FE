import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Card,
  Form,
  Input,
  Button,
  Typography,
  Space,
  Select,
  Row,
  Col,
  Tag,
  Divider,
  Skeleton,
  App,
} from 'antd';
import {
  ArrowLeftOutlined,
  SaveOutlined,
  SendOutlined,
  CodeOutlined,
  AppstoreOutlined,
} from '@ant-design/icons';
import { strategyApi } from '@/api/strategy';
import type { StrategyVersion } from '@/types';
import { formulaApi, type FormulaExample } from '@/api/formula';
import { useFormulaStore, type SavedFormula } from '@/store/formula';
import { RULE_TYPES, RULE_TYPE_MAP } from '@/dsl/ruleTypes';
import { ApiError } from '@/api/client';
import FormulaEditor from '@/components/FormulaEditor';
import DslReferencePanel from '@/components/DslReferencePanel';
import FormulaExplainPanel from '@/components/FormulaExplainPanel';
import FormulaProfileSelect from '@/components/FormulaProfileSelect';
import { QUANTLAB_PROFILE, isAvailableSavedFormula, formulaProfileLabel, resolveFormulaProfile, TDX_DAILY_PROFILE, type FormulaProfile } from '@/dsl/profile';

const { Title, Text } = Typography;

interface FormValues {
  title: string;
  description: string;
  category: string;
  tags: string[];
  change_log: string;
}

export default function StrategyEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const isEdit = !!id && id !== 'new';
  const sid = isEdit ? Number(id) : 0;
  const [form] = Form.useForm<FormValues>();
  const [rules, setRules] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<FormulaProfile>(QUANTLAB_PROFILE);
  const [initializedId, setInitializedId] = useState<number>();
  const draftProfile = initializedId === sid ? profile : QUANTLAB_PROFILE;
  const formulaStore = useFormulaStore();

  const strategyQuery = useQuery({
    queryKey: ['strategy', sid],
    queryFn: () => strategyApi.get(sid),
    enabled: isEdit,
  });

  const versionQuery = useQuery({
    queryKey: ['strategy-versions', sid],
    queryFn: () => strategyApi.listVersions(sid),
    enabled: isEdit,
  });

  const { data: remoteFormulas = [] } = useQuery({
    queryKey: ['saved-formulas', 'mine'],
    queryFn: () => formulaApi.listSaved({ scope: 'mine', limit: 200 }),
    retry: false,
  });

  const savedFormulas: SavedFormula[] = (remoteFormulas.length > 0 ? remoteFormulas : formulaStore.formulas)
    .filter(isAvailableSavedFormula);
  const strategy = strategyQuery.data;
  const versions = versionQuery.data;

  useEffect(() => {
    if (initializedId === sid || (isEdit && (!strategy || !versions))) return;
    const latest = versions?.[0];
    form.resetFields();
    form.setFieldsValue({
      title: strategy?.title,
      description: strategy?.description,
      category: strategy?.category ?? '选股',
      tags: strategy?.tags,
    });
    setRules(Object.fromEntries(RULE_TYPES.map(({ field }) => {
      const text = latest?.[field as keyof StrategyVersion];
      return [field, typeof text === 'string' ? text : ''];
    })));
    setProfile(resolveFormulaProfile(latest?.formula_profile));
    setInitializedId(sid);
  }, [sid, initializedId, isEdit, strategy, versions, form]);

  const saveMutation = useMutation({
    mutationFn: async ({ values: v, publish }: { values: FormValues; publish: boolean }) => {
      if (draftProfile === TDX_DAILY_PROFILE) {
        const catalogue = await formulaApi.getCatalogue(draftProfile).catch(() => undefined);
        if (!catalogue?.profileConfirmed) {
          throw new ApiError(503, '当前服务无法确认通达信日线口径，策略未保存', 503);
        }
      }
      const strategyData = { title: v.title, description: v.description, category: v.category, tags: v.tags };
      const targetId = isEdit ? sid : await strategyApi.create(strategyData);
      if (isEdit) await strategyApi.update(targetId, strategyData);
      const versionId = await strategyApi.createVersion(targetId, {
        ...rules,
        formula_profile: draftProfile,
        change_log: v.change_log || (isEdit ? '更新版本' : '初始版本'),
      });
      if (publish) await strategyApi.publish(targetId, versionId);
      return { targetId, publish };
    },
    onSuccess: ({ targetId, publish }) => {
      qc.invalidateQueries({ queryKey: ['strategies'] });
      qc.invalidateQueries({ queryKey: ['strategy', targetId] });
      qc.invalidateQueries({ queryKey: ['strategy-versions', targetId] });
      message.success(publish ? '策略已发布' : isEdit ? '版本已保存' : '策略已创建');
      navigate(`/strategies/${targetId}`);
    },
    onError: (e) => {
      message.error(e instanceof ApiError ? e.message : '保存失败');
    },
  });

  const loadError = isEdit && (strategyQuery.isError || versionQuery.isError);
  if (initializedId !== sid && loadError) {
    return <Alert type="error" showIcon title="策略版本加载失败" action={
      <Button onClick={() => { void strategyQuery.refetch(); void versionQuery.refetch(); }}>重试</Button>
    } />;
  }
  if (initializedId !== sid) return <Skeleton active paragraph={{ rows: 10 }} />;

  const submitting = saveMutation.isPending;
  const saveStrategy = async (publish: boolean) => {
    if (submitting) return;
    const values = await form.validateFields().catch(() => undefined);
    if (values) saveMutation.mutate({ values, publish });
  };

  const updateRule = (field: string, val: string) => {
    setRules((prev) => ({ ...prev, [field]: val }));
  };

  // When a saved formula is picked from the dropdown, write its expression
  // into the rule slot. The user can still edit inline afterwards.
  const pickFormula = (field: string, formulaId: string) => {
    const f = savedFormulas.find((x) => x.id === formulaId);
    if (!f) return;
    const sourceProfile = resolveFormulaProfile(f.formula_profile);
    if (sourceProfile === draftProfile) {
      updateRule(field, f.expression);
      return;
    }
    modal.confirm({
      title: '公式库口径与当前版本不同',
      content: `「${f.name}」使用${formulaProfileLabel(sourceProfile)}。继续将把新版本的所有规则切换到此口径，请检查其他规则。`,
      okText: '切换口径并复用',
      cancelText: '取消复用',
      onOk: () => {
        setProfile(sourceProfile);
        updateRule(field, f.expression);
      },
    });
  };

  const applyExample = (example: FormulaExample) => {
    const rule = RULE_TYPES.find((item) => item.type === example.rule_type);
    if (!rule) {
      message.warning('该示例暂不匹配当前策略槽位');
      return;
    }
    updateRule(rule.field, example.expression);
    message.success(`已套用到${rule.label}`);
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Space>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)} style={{ color: '#8b949e' }} />
          <Title level={4} style={{ margin: 0 }}>{isEdit ? '编辑策略' : '新建策略'}</Title>
        </Space>
        <Space>
          <Button icon={<SaveOutlined />} loading={submitting && !saveMutation.variables?.publish} disabled={submitting} onClick={() => void saveStrategy(false)}>
            保存草稿
          </Button>
          <Button type="primary" icon={<SendOutlined />} loading={submitting && saveMutation.variables?.publish} disabled={submitting} onClick={() => void saveStrategy(true)}>
            保存并发布
          </Button>
        </Space>
      </div>

      <Row gutter={24}>
        <Col xs={24} md={17}>
          <Card title={<Space><CodeOutlined /> 策略信息</Space>}>
            <Form form={form} layout="vertical" requiredMark>
              <Form.Item name="title" label="策略名称" rules={[{ required: true, message: '请输入策略名称' }, { max: 60 }]}>
                <Input placeholder="例如：价量趋势选股" />
              </Form.Item>
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item name="category" label="分类">
                    <Input placeholder="选股 / 趋势 / 套利" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={16}>
                  <Form.Item name="tags" label="标签">
                    <Select mode="tags" placeholder="回车添加标签" tokenSeparators={[',']} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="description" label="策略描述">
                <Input.TextArea rows={2} placeholder="简述策略逻辑与适用场景" />
              </Form.Item>
            </Form>
          </Card>

          <Card
            title={<Space><AppstoreOutlined /> 策略组合</Space>}
            style={{ marginTop: 16 }}
            extra={<Text type="secondary" style={{ fontSize: 12 }}>从公式库选择或直接编辑</Text>}
          >
            <div style={{ marginBottom: 16 }}>
              <Text strong style={{ display: 'block', marginBottom: 6 }}>公式口径</Text>
              <FormulaProfileSelect value={draftProfile} onChange={setProfile} disabled={submitting} />
              <div><Text type="secondary">口径适用于本次保存的新版本及其全部规则。</Text></div>
            </div>
            {RULE_TYPES.map((rt) => (
              <RuleSlot
                key={rt.type}
                def={rt}
                value={rules[rt.field] ?? ''}
                profile={draftProfile}
                formulas={savedFormulas.filter((f) => f.rule_type === rt.type)}
                onChange={(val) => updateRule(rt.field, val)}
                onPick={(fid) => pickFormula(rt.field, fid)}
              />
            ))}
            <Divider style={{ margin: '12px 0' }} />
            <Form form={form} layout="vertical">
              <Form.Item name="change_log" label="变更说明">
                <Input placeholder="本次修改的要点" />
              </Form.Item>
            </Form>
          </Card>
        </Col>

        <Col xs={24} md={7}>
          <DslReferencePanel profile={draftProfile} onApplyExample={applyExample} />
        </Col>
      </Row>
    </Space>
  );
}

function RuleSlot({
  def,
  value,
  formulas,
  profile,
  onChange,
  onPick,
}: {
  def: (typeof RULE_TYPES)[number];
  value: string;
  formulas: SavedFormula[];
  profile: FormulaProfile;
  onChange: (val: string) => void;
  onPick: (formulaId: string) => void;
}) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div className="responsive-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <Space size={6}>
          <Text strong>{def.label}</Text>
          <Tag bordered={false} style={{ fontSize: 10 }}>{def.returnType}</Tag>
          {!def.required && <Tag bordered={false} style={{ fontSize: 10 }}>可选</Tag>}
        </Space>
        {formulas.length > 0 && (
          <Select
            size="small"
            placeholder="从公式库选择…"
            aria-label={`从公式库选择${def.label}`}
            style={{ width: 180 }}
            value={null}
            suffixIcon={<AppstoreOutlined />}
            options={formulas.map((f) => ({
              label: <>{f.name} <Text type="secondary">{formulaProfileLabel(f.formula_profile)}</Text></>,
              value: f.id,
            }))}
            onChange={onPick}
          />
        )}
      </div>
      <FormulaEditor
        value={value}
        profile={profile}
        onChange={onChange}
        placeholder={def.example}
        height="72px"
        validate={!!value}
      />
      <FormulaExplainPanel formula={value} profile={profile} buttonText="解释规则" compact />
    </div>
  );
}
