import { Button, Space, Tag, Typography } from 'antd';
import FormulaEditor from '@/components/FormulaEditor';
import FormulaExplainPanel from '@/components/FormulaExplainPanel';
import type { RULE_TYPES } from '@/dsl/ruleTypes';
import { type FormulaProfile } from '@/dsl/profile';
const { Text } = Typography;
export function RuleSlot({
  onFocus,
  onDiagnostic,
  def,
  value,
  profile,
  onChange,
  selectionExample,
  disabled,
}: {
  onFocus: () => void;
  onDiagnostic: (text: string, problem: string) => void;
  def: (typeof RULE_TYPES)[number];
  value: string;
  profile: FormulaProfile;
  onChange: (val: string) => void;
  selectionExample: boolean;
  disabled: boolean;
}) {
  return (
    <div onFocus={onFocus} id={'rule-' + def.field} style={{ marginBottom: 16 }}>
      <div
        className="responsive-toolbar"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}
      >
        <Space size={6}>
          <Text strong>{def.label}</Text>
          <Tag bordered={false} style={{ fontSize: 10 }}>
            {def.returnType}
          </Tag>
          {!def.required && (
            <Tag bordered={false} style={{ fontSize: 10 }}>
              可选
            </Tag>
          )}
        </Space>
      </div>
      {selectionExample && !value.trim() && (
        <div className="st-note st-line">
          <div>
            <strong>示例，尚未应用</strong>
            <div style={{ overflowWrap: 'anywhere' }}><code>{def.example}</code></div>
          </div>
          <Button
            disabled={disabled}
            onClick={() => {
              if (!disabled && !value.trim()) onChange(def.example);
            }}
          >
            使用此公式
          </Button>
        </div>
      )}
      <FormulaEditor
        backtest
        onDiagnostic={onDiagnostic}
        value={value}
        profile={profile}
        onChange={onChange}
        placeholder={selectionExample ? '请输入选股公式' : def.example}
        height="155px"
        validate={!!value}
      />
      <FormulaExplainPanel formula={value} profile={profile} buttonText="解释规则" compact />
    </div>
  );
}
