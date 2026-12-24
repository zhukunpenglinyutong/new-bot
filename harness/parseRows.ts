import type { z } from 'zod'

export function parseRows<T>(schema: z.ZodType<T>, rows: Record<string, unknown>[]): T[] {
  return rows.flatMap((row) => {
    try {
      const parsed = schema.safeParse(JSON.parse(String(row.data)))
      return parsed.success ? [parsed.data] : []
    } catch {
      return [] // a hand-edited row that is not JSON is skipped, not fatal
    }
  })
}
