import { z } from 'zod'

/** DB 边界的收窄：text/jsonb 列里的值进门前过一遍 schema，不对就抛可读错误（AGENTS「边界与错误」）。 */
export function checked<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new Error(`${what}不合法：${parsed.error.issues[0]?.message}`)
  return parsed.data
}
