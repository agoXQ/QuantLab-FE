import { uniqueKey } from '@/features/research/hub';
import { useEffect } from 'react';
import { useTokenStore } from '@/store/auth';
import { pageSlice, pageSize } from '@/features/research/hub';
import '@/features/research/hub.css';
import RouteButton from '@/components/RouteButton';
import { TDX_DAILY_PROFILE, formulaProfileLabel, resolveFormulaProfile } from '@/dsl/profile';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Typography,
  Space,
  Button,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  Empty,
  Popconfirm,
  App,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ExperimentOutlined,
  FilterOutlined,
  ShareAltOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { type SavedFormula } from '@/store/formula';
import { useNavigate } from 'react-router-dom';
import { RULE_TYPES, RULE_TYPE_MAP, type RuleType } from '@/dsl/ruleTypes';
import FormulaEditor from '@/components/FormulaEditor';
import { formulaApi, type FormulaExample } from '@/api/formula';
import { ApiError } from '@/api/client';
import { queryDisplay } from '@/utils/queryDisplay';
import DslReferencePanel from '@/components/DslReferencePanel';
import { useFormulaCatalogue } from '@/hooks/useFormulaCatalogue';
import { isAvailableFormula } from '@/dsl/availability';
import FormulaExplainPanel from '@/components/FormulaExplainPanel';
import CommunityPublishModal, { type CommunityPublishTarget } from '@/components/CommunityPublishModal';

const { Text } = Typography;

interface EditForm {
  name: string;
  rule_type: RuleType;
  description: string;
}

export default function FormulaWorkshop() {
  const uid = useTokenStore((s) => s.userId);
  return uid ? <Library key={uid} uid={uid} /> : null;
}
function Library({ uid }: { uid: number }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [scope, setScope] = useState<'square' | 'mine'>('mine');
  const [filter, setFilter] = useState<string>('all');
  const [editing, setEditing] = useState<SavedFormula | null>(null);
  const [creating, setCreating] = useState(false);
  const [publishTarget, setPublishTarget] = useState<CommunityPublishTarget | null>(null);
  const [form] = Form.useForm<EditForm>();
  const [expr, setExpr] = useState('');
  const profile = TDX_DAILY_PROFILE;

  const catalogue = useFormulaCatalogue(profile);

  const [input, setInput] = useState(''),
    [q, setQ] = useState(''),
    [page, setPage] = useState(1);
  const [reference, setReference] = useState(false);
  const localKey = 'ql-formula-drafts-' + uid;
  const [temporary, setTemporary] = useState<SavedFormula[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(localKey) || '[]');
    } catch {
      return [];
    }
  });
  function stash(rows: SavedFormula[]) {
    localStorage.setItem(localKey, JSON.stringify(rows));
    setTemporary(rows);
  }
  useEffect(() => {
    if (input.trim() === q) return;
    const timer = setTimeout(() => {
      setQ(input.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [input, q]);
  const square = scope === 'square';
  const remote = useQuery({
    queryKey: ['saved-formulas', 'paged', uid, scope, filter, q, page],
    queryFn: ({ signal }) =>
      formulaApi.pageSaved(
        {
          limit: pageSize,
          offset: (page - 1) * pageSize,
          scope: square ? 'public' : 'mine',
          q,
          rule_type: filter === 'all' ? undefined : (filter as RuleType),
        },
        signal,
      ),
    retry: false,
  });
  const samples = useQuery({
    queryKey: ['formula-examples'],
    queryFn: () => formulaApi.listExamples(),
    enabled: square,
    staleTime: 600000,
  });
  const functions = new Set(catalogue.data?.map((fn) => fn.name.toUpperCase()));
  const match = (f: SavedFormula) =>
    (filter === 'all' || f.rule_type === filter) &&
    [f.name, f.expression, f.description].join(' ').toLowerCase().includes(q.toLowerCase());
  const examples = (samples.data ?? [])
    .filter((e) => catalogue.data && isAvailableFormula(e.expression, functions))
    .map(
      (e) =>
        ({
          id: 'example-' + e.id,
          name: e.title,
          expression: e.expression,
          rule_type: e.rule_type,
          description: e.description,
          visibility: 2,
          created_at: 0,
          updated_at: 0,
          formula_profile: profile,
        }) as SavedFormula,
    );
  const extra = (square ? examples : temporary).filter(match);
  const total = remote.data?.total ?? remote.data?.items.length ?? 0;
  const slice = pageSlice(page, total, extra);
  const sources = [
    { label: square ? '公开公式' : '我的公式', query: remote, hasRows: !!remote.data?.items.length },
    ...(square ? [
      { label: '平台示例', query: samples, hasRows: !!samples.data?.length },
      { label: '函数目录', query: catalogue, hasRows: !!catalogue.data?.length },
    ] : []),
  ].map(source => ({ ...source, state: queryDisplay(source.query, source.hasRows) }));
  const denied = sources.find(({ query }) =>
    query.error instanceof ApiError && [401, 403].includes(query.error.status));
  const debouncing = input.trim() !== q;
  const ready = !debouncing && sources.every(({ state }) => state === 'ready');
  const correcting = ready && page !== slice.page;
  const complete = ready && !correcting;
  const filtered = !!q || filter !== 'all';
  useEffect(() => {
    if (correcting) setPage(slice.page);
  }, [correcting, slice.page]);
  const waiting = debouncing || correcting || sources.some(({ state }) => state === 'loading');
  const shown = [...(remote.data?.items ?? []), ...(page === slice.page ? slice.examples : [])];
  function turn(n: number) {
    setPage(n);
    document.getElementById('formula-results')?.scrollIntoView({ block: 'nearest' });
  }
  const pager =
    slice.pages > 1 && complete ? (
      <div className="pager">
        <Button aria-label="上一页" disabled={slice.page <= 1} onClick={() => turn(page - 1)}>
          ‹
        </Button>
        <span>
          {slice.page} / {slice.pages}
        </span>
        <Button aria-label="下一页" disabled={slice.page >= slice.pages} onClick={() => turn(page + 1)}>
          ›
        </Button>
      </div>
    ) : null;
  function openTool(f: SavedFormula, target: string) {
    const field = RULE_TYPE_MAP[f.rule_type].field;
    navigate(target + (target === '/strategies/new' ? '?blank=' + uniqueKey() : ''), {
      state: { formulaSeed: { uid, field, text: f.expression } },
    });
  }
  const saveFormula = useMutation({
    mutationFn: (payload: Parameters<typeof formulaApi.createSaved>[0] & { id?: string }) =>
      payload.id ? formulaApi.updateSaved(payload.id, payload) : formulaApi.createSaved(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['saved-formulas'] });
    },
  });

  const deleteFormula = useMutation({
    mutationFn: (id: string) => formulaApi.deleteSaved(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['saved-formulas'] });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setCreating(true);
    setExpr('');

    form.resetFields();
    form.setFieldsValue({ rule_type: filter === 'all' ? 'stock_select' : (filter as RuleType) });
  };

  const openEdit = (f: SavedFormula) => {
    setEditing(f);
    setCreating(false);
    setExpr(f.expression);

    form.setFieldsValue({
      name: f.name,
      rule_type: f.rule_type,
      description: f.description,
    });
  };

  const applyExample = (example: FormulaExample) => {
    setEditing(null);
    setCreating(true);
    setExpr(example.expression);

    form.resetFields();
    form.setFieldsValue({
      name: example.title,
      rule_type: example.rule_type,
      description: example.description,
    });
    message.success('已套用示例公式');
  };

  const handleSave = async () => {
    const v = await form.validateFields();
    if (!expr.trim()) {
      message.error('请输入公式表达式');
      return;
    }
    const validation = await formulaApi.validate(expr, profile);
    if (resolveFormulaProfile(validation.formula_profile) !== profile) {
      message.error('校验返回的口径与所选口径不一致');
      return;
    }
    if (!validation.valid) {
      message.error(validation.error || '该公式包含已下架或暂不支持的能力');
      return;
    }
    const payload = {
      name: v.name,
      rule_type: v.rule_type,
      expression: expr,
      formula_profile: TDX_DAILY_PROFILE as typeof TDX_DAILY_PROFILE,
      description: v.description,
    };
    if (editing) {
      if (editing.id.startsWith('temp-')) {
        await saveFormula.mutateAsync(payload);
        stash(temporary.filter((t) => t.id !== editing.id));
      } else {
        await saveFormula.mutateAsync({ ...payload, id: editing.id });
      }
      message.success('公式已更新');
    } else {
      try {
        await saveFormula.mutateAsync(payload);
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          message.error(e.message);
          return;
        }
        stash([
          {
            ...payload,
            description: payload.description || '',
            id: 'temp-' + uniqueKey(),
            visibility: 1,
            created_at: Date.now(),
            updated_at: Date.now(),
          },
          ...temporary,
        ]);
        setScope('mine');
        setFilter('all');
        setInput('');
        setQ('');
        setPage(1);
        message.warning(
          e instanceof ApiError ? `后端保存失败，已暂存本地：${e.message}` : '后端保存失败，已暂存本地',
        );
        setEditing(null);
        setCreating(false);
        return;
      }
      message.success('公式已保存');
    }
    setScope('mine');
    setPage(1);
    setFilter('all');
    setInput('');
    setQ('');
    setEditing(null);
    setCreating(false);
  };

  const currentType = Form.useWatch('rule_type', form) as RuleType | undefined;
  const typeDef = currentType ? RULE_TYPE_MAP[currentType] : undefined;

  if (denied) return (
    <Alert type="error" title="登录已失效或无权访问公式库"
      action={<Button onClick={() => denied.query.refetch()}>重试</Button>} />
  );

  return (
    <section className="hub">
      <div className="spread">
        <h1>公式库</h1>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建公式
        </Button>
      </div>
      <div className="hubtabs fnav">
        {(['mine', 'square'] as const).map((k) => (
          <button
            key={k}
            aria-selected={scope === k}
            onClick={() => {
              setScope(k);
              setPage(1);
            }}
          >
            {k === 'mine' ? '我的公式' : '公式广场'}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <Input
          className="search"
          allowClear
          placeholder="搜索公式名称、表达式"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <Button icon={<FilterOutlined />} onClick={() => navigate('/formulas/screener')}>
          公式选股
        </Button>
        <Button icon={<ExperimentOutlined />} onClick={() => navigate('/formulas/sandbox')}>
          公式试算
        </Button>
      </div>
      <div className="choices">
        {['all', ...[0, 6, 1, 2, 3, 4, 5].map((i) => RULE_TYPES[i].type)].map((k) => (
          <button
            key={k}
            className="choice"
            aria-pressed={filter === k}
            onClick={() => {
              setFilter(k);
              setPage(1);
            }}
          >
            {k === 'all' ? '全部' : RULE_TYPE_MAP[k as RuleType].label.replace('规则', '')}
          </button>
        ))}
      </div>
      <div className="spread" id="formula-results">
        <div className="flow">
          <small aria-live="polite">
            {complete ? total + extra.length + ' 个公式' : waiting ? '加载中' : null}
          </small>
          {pager}
        </div>
        <div className="flow">
          <Button type="link" style={{ padding: 4 }} onClick={() => setReference(true)}>
            函数参考
          </Button>
          <RouteButton type="text" style={{ padding: 4 }} to="/learn/formula">
            选股教程
          </RouteButton>
        </div>
      </div>
      {!debouncing && sources.map(({ label, query, state }) => {
        if (state === 'failed' || state === 'stale') return (
          <Alert key={label} type="warning"
            title={label + (state === 'stale' ? '更新失败，当前显示上次数据' : '加载失败')}
            action={<Button onClick={() => query.refetch()}>重试</Button>} />
        );
        if (state === 'paused' || state === 'paused-refresh')
          return <p key={label} role="status">{label}等待网络恢复{state === 'paused-refresh' && '，当前显示上次数据'}</p>;
        if (state === 'refreshing')
          return <p key={label} role="status">{label}正在更新，当前显示上次数据…</p>;
        return null;
      })}
      {complete && !shown.length && total + extra.length === 0 && (
        <Empty description={filtered ? '没有匹配的公式' : square ? '暂无公开公式或可用示例' : '还没有公式'}>
          {filtered && <Button
            onClick={() => {
              setInput('');
              setQ('');
              setFilter('all');
              setPage(1);
            }}
          >
            清空筛选
          </Button>}
        </Empty>
      )}
      {!debouncing && !correcting &&
        shown.map((f) => {
          const example = f.id.startsWith('example-'),
            temp = f.id.startsWith('temp-');
          const def = RULE_TYPE_MAP[f.rule_type],
            disabled = !def || !!f.validation_error || resolveFormulaProfile(f.formula_profile) !== profile;
          return (
            <article className="entry" key={f.id}>
              <div>
                <h3>
                  {f.name} <Tag color="blue">{def?.label.replace('规则', '')}</Tag>
                </h3>
                <p className="sub">{f.description}</p>
                <small>
                  {def?.returnType} ·{' '}
                  {example ? '平台示例' : temp ? '本机暂存' : f.visibility === 2 ? '公开' : '私有'} ·{' '}
                  {formulaProfileLabel(f.formula_profile)}{' '}
                  {f.updated_at ? dayjs(f.updated_at).format('MM-DD') : ''}
                </small>
                {disabled && (
                  <div>
                    <Text type="warning">{f.validation_error || '请核对原口径后重新保存'}</Text>
                  </div>
                )}
              </div>
              <code>{f.expression}</code>
              <div className="flow">
                {square ? (
                  <Button
                    onClick={() => {
                      openCreate();
                      setExpr(f.expression);
                      form.setFieldsValue({
                        name: f.name,
                        rule_type: f.rule_type,
                        description: f.description,
                      });
                    }}
                  >
                    {example ? '套用' : '复用'}
                  </Button>
                ) : (
                  <Button icon={<EditOutlined />} onClick={() => openEdit(f)}>
                    编辑
                  </Button>
                )}
                <Button disabled={disabled} onClick={() => openTool(f, '/formulas/sandbox')}>
                  试算
                </Button>
                <Button disabled={disabled} className="accent" onClick={() => openTool(f, '/strategies/new')}>
                  用于新策略
                </Button>
                <Button
                  aria-label="分享公式"
                  icon={<ShareAltOutlined />}
                  onClick={() =>
                    setPublishTarget({
                      contentType: 'formula',
                      objectId: Number.isInteger(Number(f.id)) ? Number(f.id) : undefined,
                      objectKey: example ? 'formula-example:' + f.id.slice(8) : 'formula:' + f.id,
                      visibility: f.visibility,
                      label: f.name,
                      title: '分享公式：' + f.name,
                      summary: [f.description, f.expression].filter(Boolean).join('\n\n'),
                    })
                  }
                />
                {!square && (
                  <Popconfirm
                    title="删除该公式？"
                    onConfirm={async () => {
                      if (temp) stash(temporary.filter((t) => t.id !== f.id));
                      else {
                        try {
                          await deleteFormula.mutateAsync(f.id);
                        } catch {
                          message.error('删除失败，请重试');
                          return;
                        }
                      }
                      message.success('已删除');
                    }}
                  >
                    <Button aria-label="删除公式" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )}
              </div>
            </article>
          );
        })}
      {pager}
      <Modal title="函数参考" open={reference} onCancel={() => setReference(false)} footer={null} width={850}>
        <DslReferencePanel
          profile={profile}
          onApplyExample={(e) => {
            setReference(false);
            applyExample(e);
          }}
        />
      </Modal>
      <Modal
        title={editing ? '编辑公式' : '新建公式'}
        open={creating || !!editing}
        onCancel={() => {
          setCreating(false);
          setEditing(null);
        }}
        onOk={() =>
          handleSave().catch((e) => {
            if (e instanceof Error) message.error(e.message);
          })
        }
        confirmLoading={saveFormula.isPending}
        okText="保存"
        width={640}
        forceRender
      >
        <Form form={form} layout="vertical" requiredMark>
          <Form.Item
            name="name"
            label="公式名称"
            rules={[{ required: true, message: '请输入名称' }, { max: 40 }]}
          >
            <Input placeholder="例如：价量趋势选股" />
          </Form.Item>
          <Form.Item name="rule_type" label="公式类型" rules={[{ required: true }]}>
            <Select
              options={RULE_TYPES.map((r) => ({
                label: `${r.label}（${r.returnType}）`,
                value: r.type,
              }))}
            />
          </Form.Item>
          {typeDef && (
            <div
              style={{
                marginBottom: 12,
                padding: '8px 12px',
                background: '#0d1117',
                borderRadius: 6,
                border: '1px solid #21262d',
              }}
            >
              <Space size={8}>
                <ExperimentOutlined style={{ color: '#16c784' }} />
                <Text style={{ fontSize: 12, color: '#8b949e' }}>{typeDef.hint}</Text>
              </Space>
              <pre
                style={{
                  margin: '4px 0 0',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 11,
                  color: '#16c784',
                }}
              >
                {typeDef.example}
              </pre>
            </div>
          )}
          {editing?.validation_error && <Text type="warning">{editing.validation_error}</Text>}
          <Form.Item label="公式表达式" required>
            <FormulaEditor
              value={expr}
              profile={profile}
              onChange={setExpr}
              placeholder="输入 DSL 表达式..."
              height="100px"
            />
          </Form.Item>
          <FormulaExplainPanel formula={expr} profile={profile} />
          <Form.Item name="description" label="描述">
            <Input placeholder="一句话说明公式用途" />
          </Form.Item>
        </Form>
      </Modal>
      <CommunityPublishModal
        open={!!publishTarget}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPublishTarget(null);
        }}
        initialTarget={publishTarget}
        onPublished={(contentId) => navigate(`/community/${contentId}`)}
      />
    </section>
  );
}
