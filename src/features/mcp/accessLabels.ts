export const scopes: Record<string, string> = {
  'research:guide': '资料与校验',
  'strategy:read': '策略读取',
  'strategy:write': '策略写入',
  'backtest:read': '回测读取',
  'backtest:run': '回测执行',
}

export function clientLabel(id: string) {
  return /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)
    ? '客户端 ' + id.slice(0,4) + '…' + id.slice(-4) : id
}

export function date(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {hour12:false})
}
