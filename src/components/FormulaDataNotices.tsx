import { Alert, Space } from 'antd';
import type { FormulaDataDiagnostics } from '@/api/formula';

function affectedSecurities(codes: string[]) {
  const sample = codes.slice(0, 8).join('、');
  return codes.length > 8 ? `${sample} 等 ${codes.length} 只证券` : sample;
}

export default function FormulaDataNotices({ result }: { result: FormulaDataDiagnostics }) {
  const history = result.history_insufficient;
  const conversion = result.string_conversion_failed;
  if (!history?.length && !conversion?.length) return null;
  return (
    <Space direction="vertical" size={8} style={{ display: 'flex', marginBottom: 12 }}>
      {!!history?.length && <Alert type="warning" showIcon title="日线字段或历史数据不足" description={affectedSecurities(history)} />}
      {!!conversion?.length && <Alert type="warning" showIcon title="字符串无法转换为数值" description={affectedSecurities(conversion)} />}
    </Space>
  );
}
