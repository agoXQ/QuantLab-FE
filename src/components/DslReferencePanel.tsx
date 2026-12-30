import { useEffect, useState } from 'react';
import { Alert, Button, Card, Empty, Input, Segmented, Space, Spin, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { formulaApi, type FormulaExample, type FunctionParam } from '@/api/formula';
import { isAvailableFormula } from '@/dsl/availability';
import { CATEGORY_LABEL, sortCategorizedItems } from '@/dsl/categories';
import { catalogueVariables } from '@/dsl/language';
import { numberedOptions } from '@/dsl/numberedFunctions';
import { formulaProfileLabel, type FormulaProfile } from '@/dsl/profile';
import { useFormulaCatalogue } from '@/hooks/useFormulaCatalogue';

const { Text } = Typography;
const pageSize = 10;

const sections = [
  { value: 'functions', label: '函数' },
  { value: 'variables', label: '字段' },
  { value: 'examples', label: '示例' },
] as const;

type Section = (typeof sections)[number]['value'];

interface ReferenceEntry {
  name: string;
  code: string;
  description: string;
  category: string;
  result: string;
  dependencies?: string[];
  parameters?: FunctionParam[];
  numbers?: ReturnType<typeof numberedOptions>;
  example?: FormulaExample;
}

export default function DslReferencePanel({ profile, onApplyExample }: {
  profile: FormulaProfile;
  onApplyExample?: (example: FormulaExample) => void;
}) {
  const catalogue = useFormulaCatalogue(profile);
  const [section, setSection] = useState<Section>('functions');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [profile]);

  const examples = useQuery({
    queryKey: ['formula-examples'],
    queryFn: formulaApi.listExamples,
    enabled: section === 'examples',
    staleTime: 600_000,
    retry: false,
  });

  const functions = catalogue.data ?? [];
  const label = sections.find(item => item.value === section)!.label;
  let entries: ReferenceEntry[];
  switch (section) {
    case 'variables':
      entries = sortCategorizedItems(catalogueVariables(functions)).map(v => ({
        name: v.name, code: v.name, description: v.description, category: v.category, result: v.type,
      }));
      break;
    case 'examples': {
      const offered = new Set(functions.map(fn => fn.name.toUpperCase()));
      entries = (examples.data ?? []).filter(example => isAvailableFormula(example.expression, offered)).map(example => ({
        name: example.title, code: example.expression, description: example.description,
        category: '公式示例', result: example.return_type, example,
      }));
      break;
    }
    default:
      entries = functions.map(fn => ({
        name: fn.name, code: `${fn.name}(${fn.params.map(param => param.name).join(', ')})`,
        description: [fn.description, fn.backtest_hint && `回测 · ${fn.backtest_hint}`].filter(Boolean).join(' · '), category: fn.category, result: fn.return_type,
        dependencies: fn.data_dependencies, parameters: fn.params, numbers: numberedOptions(fn.name, functions),
      }));
  }

  const keyword = search.trim().toUpperCase();
  const filtered = entries.filter(entry => entry.name.toUpperCase().includes(keyword));
  const lastPage = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, lastPage);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const activeQuery = section === 'examples' && catalogue.isSuccess ? examples : catalogue;

  return (
    <Card role="region" aria-label="DSL 参考" title="DSL 参考"
      extra={<Text type="secondary">{formulaProfileLabel(profile)}</Text>}
      styles={{ body: { padding: 16 } }}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Segmented<Section>
          aria-label="参考类型"
          value={section}
          options={sections.map(({ value, label }) => ({ value, label }))}
          onChange={(value) => { setSection(value); setSearch(''); setPage(1); }}
        />
        <Input
          allowClear
          aria-label={`按${label}名搜索`}
          placeholder={`按${label}名搜索`}
          prefix={<SearchOutlined />}
          value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }}
        />
        {activeQuery.isPending ? (
          <Space role="status"><Spin size="small" />{catalogue.isPending ? '正在加载函数目录' : '正在加载示例'}</Space>
        ) : activeQuery.isError ? (
          <Alert type="warning" showIcon title={activeQuery.error.message}
            action={<Button size="small" onClick={() => void activeQuery.refetch()}>重试</Button>} />
        ) : (
          <>
            {section === 'functions' && <Text type="secondary">输入时自动补全，Ctrl+Space 手动触发，Tab 或 Enter 确认。</Text>}
            {visible.length ? visible.map(entry => (
              <ReferenceItem key={entry.example?.id ?? entry.name} entry={entry} onApplyExample={onApplyExample} />
            )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword ? `没有匹配的${label}` : `当前没有可用${label}`} />}
            {filtered.length > 0 && (
              <div>
                <Text type="secondary">共 {filtered.length} 个{label}</Text>
                <Space wrap size={6} style={{ display: 'flex', marginTop: 6 }}>
                  <Button size="small" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>上一页</Button>
                  <Text type="secondary" aria-live="polite">第 {currentPage} / {lastPage} 页</Text>
                  <Button size="small" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>下一页</Button>
                </Space>
              </div>
            )}
          </>
        )}
      </Space>
    </Card>
  );
}

function ReferenceItem({ entry, onApplyExample }: {
  entry: ReferenceEntry;
  onApplyExample?: (example: FormulaExample) => void;
}) {
  const { example } = entry;
  return (
    <div style={{ borderBottom: '1px solid #21262d', paddingBottom: 8 }}>
      <Space wrap size={4}>
        <Text code>{entry.code}</Text>
        <Tag bordered={false} style={{ margin: 0 }}>{entry.result}</Tag>
      </Space>
      <div><Text type="secondary">{CATEGORY_LABEL[entry.category] ?? entry.category}</Text></div>
      {example && <div><Text strong>{example.title}</Text></div>}
      <div><Text>{entry.description}</Text></div>
      {!!entry.parameters?.length && (
        <div><Text type="secondary">{entry.parameters.map(param => `${param.name} · ${param.param_type}`).join(' / ')}</Text></div>
      )}
      {!!entry.dependencies?.length && (
        <Space wrap size={4}>
          <Text type="secondary">数据依赖</Text>
          {entry.dependencies.map(dependency => <Tag key={dependency}>{dependency}</Tag>)}
        </Space>
      )}
      {!!entry.numbers?.length && (
        <details style={{ marginTop: 4 }}>
          <summary>支持编号</summary>
          {entry.numbers.map(option => <div key={option.code}><Text code>{entry.name}({option.code})</Text> {option.description}</div>)}
        </details>
      )}
      {example && onApplyExample && <Button size="small" type="link" onClick={() => onApplyExample(example)}>套用</Button>}
    </div>
  );
}
