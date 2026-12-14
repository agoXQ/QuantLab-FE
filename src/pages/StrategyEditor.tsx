import { baseline, saveFlow } from '@/features/research/editor/saveFlow';
import type { Receipt, Fields as FormValues } from '@/features/research/editor/draftDb';
import { ResearchActions } from '@/features/research/shared/ResearchActions';
import { useEffect, useState, useRef } from 'react';
import { useDraft } from '@/features/research/editor/useDraft';
import { useTokenStore } from '@/store/auth';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Grid,
  Drawer,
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
  Divider,
  Skeleton,
  App,
} from 'antd';
import { ArrowLeftOutlined, SaveOutlined, CodeOutlined, AppstoreOutlined } from '@ant-design/icons';
import { strategyApi } from '@/api/strategy';
import type { StrategyVersion } from '@/types';
import { formulaApi, type FormulaExample } from '@/api/formula';
import { useFormulaStore, type SavedFormula } from '@/store/formula';
import { RULE_TYPES, RULE_TYPE_MAP } from '@/dsl/ruleTypes';
import { ApiError } from '@/api/client';
import { RuleSlot } from '@/features/research/editor/RuleSlot';
import DslReferencePanel from '@/components/DslReferencePanel';

import { isAvailableSavedFormula, TDX_DAILY_PROFILE } from '@/dsl/profile';

const { Title, Text } = Typography;

export default function StrategyEditor() {
  const { pathname, search } = useLocation();
  const uid = useTokenStore((s) => s.userId);
  return uid ? <Editor key={uid + pathname + search} uid={uid} /> : null;
}
function Editor({ uid }: { uid: number }) {
  const { search } = useLocation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = App.useApp();
  const desktop = Grid.useBreakpoint().md;
  const [drawer, setDrawer] = useState(false);
  const [diagnostics, report] = useState<Record<string, { text: string; problem: string }>>({});
  const check = (field: string, text: string, problem: string) =>
    report((d) => ({ ...d, [field]: { text, problem } }));
  const focus = (field: string) => {
    const el = document.getElementById('rule-' + field);
    const group = el?.closest('details');
    if (group) group.open = true;
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector<HTMLElement>('.cm-content')?.focus();
  };
  const isEdit = !!id && id !== 'new';
  const sid = isEdit ? Number(id) : 0;
  const [form] = Form.useForm<FormValues>();
  const [rules, setRules] = useState<Record<string, string>>({});
  const [initializedId, setInitializedId] = useState<number>();
  const draftProfile = TDX_DAILY_PROFILE;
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

  const savedFormulas: SavedFormula[] = (
    remoteFormulas.length > 0 ? remoteFormulas : formulaStore.formulas
  ).filter(isAvailableSavedFormula);
  const strategy = strategyQuery.data;
  const versions = versionQuery.data;

  useEffect(() => {
    if (initializedId === sid || (isEdit && (!strategy || !versions))) return;
    const latest = versions?.find((v) => v.id === strategy?.current_version_id) ?? versions?.[0];
    form.resetFields();
    form.setFieldsValue({
      title: strategy?.title,
      description: strategy?.description,
      category: strategy?.category ?? '选股',
      tags: strategy?.tags,
    });
    setRules(
      Object.fromEntries(
        RULE_TYPES.map(({ field }) => {
          const text = latest?.[field as keyof StrategyVersion];
          return [field, typeof text === 'string' ? text : ''];
        }),
      ),
    );
    setInitializedId(sid);
  }, [sid, initializedId, isEdit, strategy, versions, form]);

  const lock = useRef(false);
  const receipt = useRef<Receipt>({});
  const [problem, setProblem] = useState('');
  const draft = useDraft(
    uid,
    sid,
    initializedId === sid,
    baseline(strategy),
    strategy?.current_version_id,
    (row) => {
      receipt.current = row.receipt ?? {};
      form.setFieldsValue(row.fields);
      setRules(row.rules);
    },
  );
  const fieldChange = () => draft.change(form.getFieldsValue(true), rules);
  const saveMutation = useMutation({
    retry: false,
    mutationFn: async ({
      values: v,
      action,
    }: {
      values: FormValues;
      action: 'save' | 'publish' | 'configure';
    }) => {
      const submitted = draft.ref.current ?? undefined;
      setProblem('');
      const catalogue = await formulaApi.getCatalogue(draftProfile).catch(() => undefined);
      if (!catalogue?.profileConfirmed) {
        throw new ApiError(503, '当前服务无法确认通达信日线口径，策略未保存', 503);
      }
      for (const { field, label } of RULE_TYPES) {
        const text = rules[field] || '';
        if (!text.trim() && field !== 'formula_text') continue;
        const previous = diagnostics[field];
        let problem = previous?.text === text ? previous.problem : undefined;
        if (!text.trim()) problem = '请输入选股公式';
        if (problem === undefined || problem.includes('不可用') || problem.includes('不一致')) {
          const result = await formulaApi.validate(text, draftProfile).catch(() => undefined);
          problem = !result
            ? '校验服务不可用'
            : result.formula_profile !== draftProfile
              ? '校验口径不一致'
              : result.valid
                ? ''
                : result.error || '公式未通过校验';
        }
        if (problem) {
          check(field, text, problem);
          focus(field);
          throw new ApiError(400, label + ' · ' + problem, 400);
        }
      }
      const result = await saveFlow({
        uid,
        fields: v,
        rules,
        strategy,
        version: versions?.find((x) => x.id === strategy?.current_version_id) ?? versions?.[0],
        receipt: receipt.current,
        action,
        checkpoint: draft.checkpoint,
        confirm: async (content) => !!(await modal.confirm({ title: '确认版本', content })),
      });
      if (!result) return;
      const clean = await draft.saved(submitted);
      return { ...result, clean };
    },
    onSuccess: async (result) => {
      if (!result || useTokenStore.getState().userId !== uid) return;
      const { targetId, versionId, action, clean } = result;
      await Promise.all(
        [['strategies'], ['strategy', targetId], ['strategy-versions', targetId], ['research']].map((queryKey) =>
          qc.invalidateQueries({ queryKey }),
        ),
      );
      if (!clean || draft.ref.current) {
        message.info('已保存先前内容，较新修改已保留');
        return;
      }
      message.success(action === 'publish' ? '策略已发布' : '已保存版本 #' + versionId);
      if (action === 'configure') navigate('/strategies/' + targetId + '/backtest?version_id=' + versionId);
      else if (!isEdit || search) navigate('/strategies/' + targetId + '/edit', { replace: true });
    },
    onError: (e) => setProblem(e.message || '保存失败'),
  });

  const loadError = isEdit && (strategyQuery.isError || versionQuery.isError);
  if (initializedId !== sid && loadError) {
    return (
      <Alert
        type="error"
        showIcon
        title="策略版本加载失败"
        action={
          <Button
            onClick={() => {
              void strategyQuery.refetch();
              void versionQuery.refetch();
            }}
          >
            重试
          </Button>
        }
      />
    );
  }
  if (initializedId !== sid || !draft.hydrated)
    return (
      <div role="status">
        正在读取策略与本机草稿…
        <Skeleton active paragraph={{ rows: 10 }} />
      </div>
    );

  const focusTitle = () => {
    const title = document.getElementById('title');
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: 'center' });
  };
  const submitting = saveMutation.isPending;
  const saveStrategy = async (action: 'save' | 'configure' | 'publish') => {
    if (lock.current || submitting || draft.blocked) return;
    lock.current = true;
    try {
      const values = await form.validateFields().catch(() => {
        focusTitle();
        return undefined;
      });
      if (!values) return;
      if (
        action === 'publish' &&
        !(await modal.confirm({
          title: '确认公开发布？',
          content:
            values.title +
            ' · ' +
            (strategy?.current_version_id ? '基于版本 #' + strategy.current_version_id : '新建版本') +
            '，保存并公开当前内容',
          okText: '确认发布',
          cancelText: '取消发布',
        }))
      )
        return;
      if (!draft.ref.current || !draft.ref.current.fields.title) draft.change(values, rules);
      await saveMutation.mutateAsync({ values, action }).catch(() => undefined);
    } finally {
      lock.current = false;
    }
  };

  const updateRule = (field: string, val: string) => {
    if ((rules[field] ?? '') === val) return;
    const next = { ...rules, [field]: val };
    setRules(next);
    draft.change(form.getFieldsValue(true), next);
  };

  // When a saved formula is picked from the dropdown, write its expression
  // into the rule slot. The user can still edit inline afterwards.
  const pickFormula = (field: string, formulaId: string) => {
    const f = savedFormulas.find((x) => x.id === formulaId);
    if (!f) return;
    if (rules[field]?.trim())
      modal.confirm({ title: '覆盖当前规则？', onOk: () => updateRule(field, f.expression) });
    else updateRule(field, f.expression);
  };

  const applyExample = (example: FormulaExample) => {
    const rule = RULE_TYPES.find((item) => item.type === example.rule_type);
    if (!rule) {
      message.warning('该示例暂不匹配当前策略槽位');
      return;
    }
    if (rules[rule.field]?.trim()) {
      modal.confirm({ title: '覆盖当前规则？', onOk: () => updateRule(rule.field, example.expression) });
      return;
    }
    updateRule(rule.field, example.expression);
    message.success(`已套用到${rule.label}`);
  };

  const renderRule = (rt: (typeof RULE_TYPES)[number]) => (
    <RuleSlot
      key={rt.type}
      onDiagnostic={(text, problem) => check(rt.field, text, problem)}
      def={rt}
      value={rules[rt.field] ?? ''}
      profile={draftProfile}
      formulas={savedFormulas.filter((f) => f.rule_type === rt.type)}
      onChange={(val) => updateRule(rt.field, val)}
      onPick={(fid) => pickFormula(rt.field, fid)}
    />
  );
  return (
    <section className="research-page">
      <div
        className="responsive-toolbar editor-heading"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Space>
          <Button
            aria-label="返回"
            type="text"
            icon={<ArrowLeftOutlined />}
            onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/workspace'))}
            style={{ color: '#8b949e' }}
          />
          <Title level={4} style={{ margin: 0 }}>
            {isEdit ? '编辑策略' : '新建策略'}
          </Title>
        </Space>
        <Space>
          {isEdit && <Button onClick={() => navigate('/strategies/' + sid)}>查看详情</Button>}
          <Button disabled={submitting || draft.blocked} onClick={() => void saveStrategy('publish')}>
            发布策略
          </Button>
        </Space>
      </div>
      {problem && (
        <Alert
          type="error"
          title={problem}
          action={<Button onClick={() => navigate('/strategies')}>查看策略</Button>}
        />
      )}
      <Text type="secondary">
        {strategy?.current_version_id ? '当前版本 #' + strategy.current_version_id : '尚未确认服务器版本'}
      </Text>
      {draft.status}
      <Space wrap>
        <Button onClick={focusTitle}>基本信息</Button>
        <Button onClick={() => focus('formula_text')}>交易规则</Button>
        <Button onClick={() => focus('position_rule')}>高级规则</Button>
        {!desktop && <Button onClick={() => setDrawer(true)}>函数参考</Button>}
      </Space>
      {RULE_TYPES.map(({ field, label }) => {
        const d = diagnostics[field];
        return d?.text === rules[field] && d?.problem ? (
          <Button danger key={field} style={{ whiteSpace: 'normal', height: 'auto' }} onClick={() => focus(field)}>
            {label} · {d.problem}
          </Button>
        ) : null;
      })}
      <Row gutter={24}>
        <Col xs={24} md={17}>
          <Card
            title={
              <Space>
                <CodeOutlined /> 策略信息
              </Space>
            }
          >
            <Form onValuesChange={fieldChange} form={form} layout="vertical" requiredMark>
              <Form.Item
                name="title"
                label="策略名称"
                rules={[{ required: true, whitespace: true, message: '请输入策略名称' }, { max: 60 }]}
              >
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
            title={
              <Space>
                <AppstoreOutlined /> 策略组合
              </Space>
            }
            style={{ marginTop: 16 }}
            extra={
              <Text type="secondary" style={{ fontSize: 12 }}>
                从公式库选择或直接编辑
              </Text>
            }
          >
            {RULE_TYPES.slice(0, 3).map(renderRule)}
            <details open={RULE_TYPES.slice(3).some((rt) => !!rules[rt.field]) || undefined}>
              <summary>高级规则 · 已填 {RULE_TYPES.slice(3).filter((rt) => rules[rt.field]).length} / 4</summary>
              {RULE_TYPES.slice(3).map(renderRule)}
            </details>{' '}
            <Divider style={{ margin: '12px 0' }} />
            <Form onValuesChange={fieldChange} form={form} layout="vertical">
              <Form.Item name="change_log" label="变更说明">
                <Input placeholder="本次修改的要点" />
              </Form.Item>
            </Form>
          </Card>
        </Col>

        {desktop ? (
          <Col xs={24} md={7} style={{ position: 'sticky', top: 12, alignSelf: 'flex-start' }}>
            <DslReferencePanel profile={draftProfile} onApplyExample={applyExample} />
          </Col>
        ) : (
          <Drawer open={drawer} onClose={() => setDrawer(false)} title="函数参考">
            <DslReferencePanel profile={draftProfile} onApplyExample={applyExample} />
          </Drawer>
        )}
      </Row>
      <ResearchActions>
        <Button
          aria-label="保存版本"
          icon={<SaveOutlined />}
          disabled={submitting || draft.blocked}
          onClick={() => void saveStrategy('save')}
        >
          保存版本
        </Button>
        <Button
          type="primary"
          disabled={submitting || draft.blocked}
          onClick={() => void saveStrategy('configure')}
        >
          保存并配置回测
        </Button>
      </ResearchActions>
    </section>
  );
}
