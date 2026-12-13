import { Radio, Typography } from 'antd';
import { useFormulaProfileAvailability } from '@/hooks/useFormulaCatalogue';
import { FORMULA_PROFILE_OPTIONS, TDX_DAILY_PROFILE, type FormulaProfile } from '@/dsl/profile';

export default function FormulaProfileSelect({
  value,
  onChange,
  disabled,
}: {
  value: FormulaProfile;
  onChange: (value: FormulaProfile) => void;
  disabled?: boolean;
}) {
  const availability = useFormulaProfileAvailability();
  const supportsCompatibility = availability.isSuccess && availability.data;
  const options = FORMULA_PROFILE_OPTIONS.map((option) => ({
    ...option,
    disabled: option.value === TDX_DAILY_PROFILE && !supportsCompatibility,
  }));

  return (
    <>
      <Radio.Group
        aria-label="公式口径"
        options={options}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
      {availability.isSuccess && !supportsCompatibility && (
        <Typography.Text type="secondary">当前服务尚未开放通达信日线口径</Typography.Text>
      )}
      {availability.isError && (
        <Typography.Text type="secondary">暂时无法确认通达信日线口径</Typography.Text>
      )}
    </>
  );
}
