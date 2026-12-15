export interface GrantSummary {
  grant_id: string
  remaining: number | null
}

export function readGrant(input: unknown): GrantSummary {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 2 ||
      !Object.hasOwn(input,'grant_id') || !Object.hasOwn(input,'remaining')) {
    throw new TypeError('授权字段不匹配')
  }
  const { grant_id, remaining } = input as Record<string, unknown>
  if (typeof grant_id !== 'string' || !grant_id.trim() ||
      (remaining !== null && (typeof remaining !== 'number' || !Number.isSafeInteger(remaining) || remaining < 0))) {
    throw new TypeError('授权标识或额度无效')
  }
  return { grant_id, remaining }
}
