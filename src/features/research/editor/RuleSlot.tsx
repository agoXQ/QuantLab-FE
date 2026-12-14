import { Select, Space, Tag, Typography } from 'antd';
import { AppstoreOutlined } from '@ant-design/icons';
import FormulaEditor from '@/components/FormulaEditor';
import FormulaExplainPanel from '@/components/FormulaExplainPanel';
import type { SavedFormula } from '@/store/formula';
import type { RULE_TYPES } from '@/dsl/ruleTypes';
import { formulaProfileLabel, type FormulaProfile } from '@/dsl/profile';
const { Text } = Typography;
export function RuleSlot({
  onDiagnostic,
  def,
  value,
  formulas,
  profile,
  onChange,
  onPick,
}: {
  onDiagnostic: (text: string, problem: string) => void;
  def: (typeof RULE_TYPES)[number];
  value: string;
  formulas: SavedFormula[];
  profile: FormulaProfile;
  onChange: (val: string) => void;
  onPick: (formulaId: string) => void;
}) {
  return (
    <div id={'rule-' + def.field} style={{ marginBottom: 16 }}>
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
        {formulas.length > 0 && (
          <Select
            size="small"
            placeholder="从公式库选择…"
            aria-label={`从公式库选择${def.label}`}
            style={{ width: 180 }}
            value={null}
            suffixIcon={<AppstoreOutlined />}
            options={formulas.map((f) => ({
              label: (
                <>
                  {f.name} <Text type="secondary">{formulaProfileLabel(f.formula_profile)}</Text>
                </>
              ),
              value: f.id,
            }))}
            onChange={onPick}
          />
        )}
      </div>
      <FormulaEditor
        onDiagnostic={onDiagnostic}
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
