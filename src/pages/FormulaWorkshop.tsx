import { uniqueKey } from '@/features/research/hub';
import { useEffect, useRef, useState } from 'react';
import { useTokenStore } from '@/store/auth';
import { pageSlice, pageSize } from '@/features/research/hub';
import '@/features/research/hub.css';
import RouteButton from '@/components/RouteButton';
import { TDX_DAILY_PROFILE, formulaProfileLabel, resolveFormulaProfile } from '@/dsl/profile';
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
import { entry, sourceName, type Entry, type SavedFormula } from '@/store/formula';
import {
  LocalErrors,
  requireAccount,
  stashOnFailure,
  useLocalFormulas,
  writeLocal,
} from '@/features/research/formulaLibrary';
import { useNavigate } from 'react-router-dom';
import { RULE_TYPES, RULE_TYPE_MAP, type RuleType } from '@/dsl/ruleTypes';
import FormulaEditor from '@/components/FormulaEditor';
import { formulaApi, type FormulaExample } from '@/api/formula';
import { queryDisplay } from '@/utils/queryDisplay';
import { ApiError } from '@/api/client';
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
  const [editing, setEditing] = useState<Entry | null>(null);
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
  const local = useLocalFormulas(uid);
  const [source, setSource] = useState<'all' | 'cloud' | 'local'>('all');
  const confirming = useRef<Entry | null>(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (input.trim() === q) return;
    const timer = setTimeout(() => {
      setQ(input.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [input, q]);
  const square = scope === 'square';
  const localOnly = !square && source === 'local';
  const remote = useQuery({
    enabled: !localOnly,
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
  const extra = (
    square ? examples.map((f) => entry(f, 'example', uid)) : source === 'cloud' ? [] : local.rows
  ).filter(match);
  const sources = [
    ...(localOnly
      ? []
      : [{ label: square ? '公开公式' : '我的公式', query: remote, hasRows: !!remote.data?.items.length }]),
    ...(square
      ? [
          { label: '平台示例', query: samples, hasRows: !!samples.data?.length },
          { label: '函数目录', query: catalogue, hasRows: !!catalogue.data?.length },
        ]
      : []),
  ].map((source) => ({ ...source, state: queryDisplay(source.query, source.hasRows) }));
  const denied = sources.find(
    ({ query }) => query.error instanceof ApiError && [401, 403].includes(query.error.status),
  );
  // Cloud access errors suppress private cached data, including drafts in the mixed view.
  // The shared browser library remains independently readable.
  const available = denied ? extra.filter((f) => f.source === 'shared') : extra;
  const data = localOnly || denied ? undefined : remote.data;
  const total = data?.total ?? data?.items.length ?? 0;
  const slice = pageSlice(page, total, available);
  const debouncing = input.trim() !== q;
  const ready = !debouncing && sources.every(({ state }) => state === 'ready');
  const correcting = ready && page !== slice.page;
  const complete = ready && !correcting && (square || source === 'cloud' || !local.errors.length);
  const filtered = !!q || filter !== 'all';
  useEffect(() => {
    if (correcting) setPage(slice.page);
  }, [correcting, slice.page]);
  const waiting = debouncing || correcting || sources.some(({ state }) => state === 'loading');
  const partial = !localOnly && (!data || remote.isError);
  const shown =
    debouncing || correcting
      ? []
      : [
          ...(data?.items ?? []).map((f) => entry(f, 'cloud', uid)),
          ...(partial ? available : slice.examples),
        ];
  function turn(n: number) {
    setPage(n);
    document.getElementById('formula-results')?.scrollIntoView({ block: 'nearest' });
  }
  const pager =
    slice.pages > 1 && ready && !correcting ? (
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

  const openEdit = (f: Entry) => {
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
    requireAccount(uid);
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
    requireAccount(uid);
    let nextSource: 'all' | 'local' = 'all';
    if (editing?.source === 'cloud') {
      await saveFormula.mutateAsync({ ...payload, id: editing.id });
      message.success('公式已更新');
    } else {
      try {
        await saveFormula.mutateAsync(payload);
      } catch (error) {
        if (editing) throw error;
        message.warning(await stashOnFailure(uid, payload, error));
        nextSource = 'local';
      }
      if (nextSource === 'all') {
        requireAccount(uid);
        if (editing?.source === 'draft') {
          try {
            await writeLocal(uid, { remove: editing, snapshot: JSON.stringify(editing) });
            message.success('公式已保存');
          } catch {
            message.warning('已保存到云端，本机暂存未清理，请核对后再删除');
          }
        } else message.success('公式已保存');
      }
    }
    setScope('mine');
    setSource(nextSource);
    setPage(1);
    setFilter('all');
    setInput('');
    setQ('');
    setEditing(null);
    setCreating(false);
  };

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await handleSave();
    } catch (error) {
      if (error instanceof Error) message.error(error.message);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  async function remove(f: Entry) {
    const target = confirming.current;
    confirming.current = null;
    if (!target || target.key !== f.key) return;
    try {
      requireAccount(uid);
      if (target.source === 'cloud') await deleteFormula.mutateAsync(target.id);
      else await writeLocal(uid, { remove: target, snapshot: JSON.stringify(target) });
      message.success('已删除');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败，请重试');
    }
  }

  const currentType = Form.useWatch('rule_type', form) as RuleType | undefined;
  const typeDef = currentType ? RULE_TYPE_MAP[currentType] : undefined;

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
        {!square && (
          <div className="choices" role="group" aria-label="公式来源">
            {(['all', 'cloud', 'local'] as const).map((s, i) => (
              <button
                key={s}
                className="choice"
                aria-pressed={source === s}
                onClick={() => {
                  setSource(s);
                  setPage(1);
                }}
              >
                {['全部来源', '云端', '本地'][i]}
              </button>
            ))}
          </div>
        )}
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
            {complete ? total + extra.length + ' 个公式' : waiting ? '加载中' : '仅显示已读取的条目'}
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
      {!square && source !== 'cloud' && <LocalErrors local={local} />}
      {!debouncing &&
        sources.map(({ label, query, state }) => {
          if (denied?.query === query)
            return (
              <Alert
                key={label}
                type="error"
                title={square ? '登录已失效或无权访问公式库' : '无权读取云端公式，请核对账号'}
                action={
                  <Button aria-label="重试" onClick={() => query.refetch()}>
                    重试
                  </Button>
                }
              />
            );
          if (state === 'failed' || state === 'stale')
            return (
              <Alert
                key={label}
                type="warning"
                title={label + (state === 'stale' ? '更新失败，当前显示上次数据' : '加载失败')}
                action={<Button onClick={() => query.refetch()}>重试</Button>}
              />
            );
          if (state === 'paused' || state === 'paused-refresh')
            return (
              <p key={label} role="status">
                {label}等待网络恢复{state === 'paused-refresh' && '，当前显示上次数据'}
              </p>
            );
          if (state === 'refreshing')
            return (
              <p key={label} role="status">
                {label}正在更新，当前显示上次数据…
              </p>
            );
          return null;
        })}
      {complete && !shown.length && total + extra.length === 0 && (
        <Empty
          description={
            filtered
              ? '没有匹配的公式'
              : square
                ? '暂无公开公式或可用示例'
                : localOnly
                  ? '还没有本地公式'
                  : source === 'cloud'
                    ? '还没有云端公式'
                    : '还没有公式'
          }
        >
          {filtered ? (
            <Button
              onClick={() => {
                setInput('');
                setQ('');
                setFilter('all');
                setPage(1);
              }}
            >
              清空筛选
            </Button>
          ) : (
            !square &&
            source !== 'all' && (
              <Button
                onClick={() => {
                  setSource('all');
                  setPage(1);
                }}
              >
                查看全部
              </Button>
            )
          )}
        </Empty>
      )}
      {shown.map((f) => {
        const example = f.source === 'example',
          shared = f.source === 'shared';
        const def = RULE_TYPE_MAP[f.rule_type],
          disabled =
            !def ||
            !f.expression.trim() ||
            !!f.validation_error ||
            resolveFormulaProfile(f.formula_profile) !== profile;
        return (
          <article className="entry" key={f.key}>
            <div>
              <h3>
                {f.name} <Tag color="blue">{def?.label?.replace('规则', '') ?? '未知类型'}</Tag>
              </h3>
              <p className="sub">{f.description}</p>
              <small>
                {def?.returnType} · {example ? '平台示例' : sourceName(f)} ·{' '}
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
                  {shared ? '另存到我的云端' : '编辑'}
                </Button>
              )}
              <Button disabled={disabled} onClick={() => openTool(f, '/formulas/sandbox')}>
                试算
              </Button>
              <Button disabled={disabled} className="accent" onClick={() => openTool(f, '/strategies/new')}>
                用于新策略
              </Button>
              {!shared && (
                <Button
                  aria-label="分享公式"
                  icon={<ShareAltOutlined />}
                  onClick={() =>
                    setPublishTarget({
                      contentType: 'formula',
                      formula: f,
                      objectId: Number.isInteger(Number(f.id)) ? Number(f.id) : undefined,
                      objectKey: example ? 'formula-example:' + f.id.slice(8) : 'formula:' + f.id,
                      visibility: f.visibility,
                      label: f.name,
                      title: '分享公式：' + f.name,
                      summary: [f.description, f.expression].filter(Boolean).join('\n\n'),
                    })
                  }
                />
              )}
              {!square && (
                <Popconfirm
                  title={'删除「' + f.name + '」？'}
                  description={
                    <div style={{ maxWidth: 240, overflowWrap: 'anywhere' }}>
                      <div>
                        {sourceName(f)} · {f.expression.slice(0, 80)}
                      </div>
                      {shared && '删除后，同一浏览器的其他账号也无法再使用这条本地公式。云端副本不受影响。'}
                    </div>
                  }
                  onOpenChange={(open) => {
                    if (open) confirming.current = f;
                  }}
                  onCancel={() => {
                    confirming.current = null;
                  }}
                  onConfirm={() => remove(f)}
                  okText="删除"
                >
                  <Button aria-label="删除公式" danger icon={<DeleteOutlined />}>
                    {f.source === 'cloud' ? null : '删除'}
                  </Button>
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
        title={editing?.source === 'shared' ? '另存到我的云端' : editing ? '编辑公式' : '新建公式'}
        open={creating || !!editing}
        onCancel={() => {
          if (busy.current) return;
          setCreating(false);
          setEditing(null);
        }}
        onOk={save}
        confirmLoading={saving}
        okText="保存"
        width={640}
        forceRender
      >
        <Form form={form} layout="vertical" requiredMark disabled={saving}>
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
