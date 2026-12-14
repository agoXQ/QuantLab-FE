import { Space, Tag, Typography } from 'antd';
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
}: {
  onFocus: () => void;
  onDiagnostic: (text: string, problem: string) => void;
  def: (typeof RULE_TYPES)[number];
  value: string;
  profile: FormulaProfile;
  onChange: (val: string) => void;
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
      <FormulaEditor
        onDiagnostic={onDiagnostic}
        value={value}
        profile={profile}
        onChange={onChange}
        placeholder={def.example}
        height="155px"
        validate={!!value}
      />
      <FormulaExplainPanel formula={value} profile={profile} buttonText="解释规则" compact />
    </div>
  );
}
