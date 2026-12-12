import { useMemo, useState, type ReactNode } from 'react';
import { Button, Card, Divider, Empty, Input, Pagination, Space, Tag, Typography } from 'antd';
import { SearchOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { formulaApi, type FormulaExample, type FunctionDefinition } from '@/api/formula';
import { CATEGORY_LABEL, sortCategorizedItems } from '@/dsl/categories';
import { BUILTIN_VARIABLES } from '@/dsl/language';
import { numberedOptions } from '@/dsl/numberedFunctions';
import { useQuery } from '@tanstack/react-query';

const { Text, Paragraph } = Typography;

export const fallbackExamples: FormulaExample[] = [
  { id: 'signal-golden-cross', title: '均线金叉信号', category: 'Signal', rule_type: 'buy_rule', return_type: 'Signal', expression: 'CROSS(MA(CLOSE,5), MA(CLOSE,20))', description: '短均线上穿长均线。', tags: ['均线', '买入'] },
  { id: 'risk-breakdown', title: '跌破趋势止损', category: 'Signal', rule_type: 'sell_rule', return_type: 'Signal', expression: 'CROSSDOWN(CLOSE, MA(CLOSE,20))', description: '收盘价跌破均线。', tags: ['均线', '卖出'] },
];

interface Props {
  functions: FunctionDefinition[];
  onApplyExample?: (example: FormulaExample) => void;
}

interface ReferenceEntry {
  id: string;
  name: string;
  code: string;
  note: string;
  category: string;
  ret: string;
  example?: FormulaExample;
}

export default function DslReferencePanel({ functions, onApplyExample }: Props) {
  const { data: remoteExamples = [] } = useQuery<FormulaExample[]>({
    queryKey: ['formula-examples'],
    queryFn: () => formulaApi.listExamples(),
    staleTime: 600_000,
    retry: false,
  });

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const examples = remoteExamples.length > 0 ? remoteExamples : fallbackExamples;
  const entries = useMemo<ReferenceEntry[]>(() => [
    ...sortCategorizedItems(functions).flatMap((fn) => {
      const category = CATEGORY_LABEL[fn.category] ?? fn.category;
      const choices = numberedOptions(fn.name, functions);
      if (choices.length > 0) {
        return choices.map(({ code, description }) => {
          const signature = `${fn.name}(${code})`;
          return {
            id: `fn-${signature}`, name: signature, code: signature,
            note: description, category, ret: fn.return_type,
          };
        });
      }
      return [{
        id: `fn-${fn.name}`,
        name: fn.name,
        code: `${fn.name}(${fn.params.map((p) => p.name).join(', ')})`,
        note: fn.description,
        category,
        ret: fn.return_type,
      }];
    }),
    ...sortCategorizedItems(BUILTIN_VARIABLES).map((v) => ({
      id: `var-${v.name}`, name: v.name, code: v.name, note: v.description,
      category: CATEGORY_LABEL[v.category] ?? v.category, ret: v.type,
    })),
    ...examples.map((example) => ({
      id: `example-${example.id}`, name: example.title, code: example.expression,
      note: `${example.title} · ${example.description}`, category: '公式示例',
      ret: example.return_type, example,
    })),
  ], [examples, functions]);
  const query = search.trim().toUpperCase();
  const filtered = entries.filter((entry) => entry.name.toUpperCase().includes(query));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <Card title={<Space><ThunderboltOutlined /> DSL 参考</Space>} styles={{ body: { padding: 16 } }}>
      <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
        输入时自动补全，Ctrl+Space 手动触发，Tab 或 Enter 确认。日线字段按交易日取值，缺失时显示数据不足。
      </Paragraph>
      <Input
        allowClear
        aria-label="搜索 DSL 名称"
        placeholder="搜索函数、字段或示例名称"
        prefix={<SearchOutlined />}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />
      <div style={{ margin: '8px 0 12px' }}>
        {visible.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的名称" />}
        {visible.map(({ example, ...entry }) => (
          <ReferenceItem
            key={entry.id}
            code={entry.code}
            note={`${entry.category} · ${entry.note}`}
            ret={entry.ret}
            action={onApplyExample && example
              ? <Button size="small" type="link" onClick={() => onApplyExample(example)}>套用</Button>
              : undefined}
          />
        ))}
      </div>
      {filtered.length > 0 && (
        <Pagination
          size="small"
          simple
          current={currentPage}
          pageSize={pageSize}
          total={filtered.length}
          showTotal={(total) => `共 ${total} 项`}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}

      <Divider style={{ margin: '10px 0' }} />
      <Space size={4} wrap>
        <Tag bordered={false} color="green">AND OR NOT</Tag>
        <Tag bordered={false} color="blue">TRUE FALSE</Tag>
        <Tag bordered={false} color="orange">+ - * / %</Tag>
        <Tag bordered={false} color="orange">&gt; &lt; &gt;= &lt;= == !=</Tag>
      </Space>
    </Card>
  );
}

function ReferenceItem({ code, note, ret, action }: { code: string; note: string; ret?: string; action?: ReactNode }) {
  return (
    <div
      style={{
        padding: '4px 0',
        borderBottom: '1px solid #21262d',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        gap: 8,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <code title={code} style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: '#e6edf3', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {code}
        </code>
        <Text style={{ fontSize: 10, color: '#8b949e' }}>{note}</Text>
      </div>
      <Space size={4} style={{ flexShrink: 0 }}>
        {ret && <Tag bordered={false} style={{ fontSize: 10, margin: 0 }}>{ret}</Tag>}
        {action}
      </Space>
    </div>
  );
}
